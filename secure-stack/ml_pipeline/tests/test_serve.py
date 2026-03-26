import importlib
import sys
import types
from pathlib import Path

import pandas as pd
from fastapi.testclient import TestClient


ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


class FakeTracerSpan:
    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False


class FakeTracer:
    def start_as_current_span(self, _name):
        return FakeTracerSpan()


class FakeEngineConnection:
    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False

    def execute(self, _query):
        return True


class FakeEngine:
    def connect(self):
        return FakeEngineConnection()


class FakeRedisClient:
    def ping(self):
        return True


class FakeSession:
    def close(self):
        return None


class FakePipeline:
    def __init__(self, *_args, **_kwargs):
        pass


class FakePredictionMonitor:
    def __init__(self, *_args, **_kwargs):
        self.calls = []

    def record_prediction(self, model_id, prediction, confidence=None, latency_ms=None, user_id=None, error=None):
        self.calls.append(
            {
                "model_id": model_id,
                "prediction": prediction,
                "confidence": confidence,
                "latency_ms": latency_ms,
                "user_id": user_id,
                "error": error,
            }
        )


class FakeChurnModel:
    def __init__(self, _pipeline):
        self.current_version = "test-version"

    def predict_churn_risk(self, _session, _user_ids):
        return pd.DataFrame(
            [
                {
                    "user_id": "user-1",
                    "churn_risk": 0.91,
                    "churn_risk_category": "high",
                },
                {
                    "user_id": "user-2",
                    "churn_risk": 0.27,
                    "churn_risk_category": "low",
                },
            ]
        )


class FailingChurnModel(FakeChurnModel):
    def predict_churn_risk(self, _session, _user_ids):
        raise ValueError("synthetic churn failure")


class FakeAnomalyDetector:
    def __init__(self, _pipeline):
        self.current_version = "test-version"

    def detect_anomalies(self, _session, score_threshold=0.4):
        assert score_threshold == 0.4
        return pd.DataFrame(
            [
                {
                    "user_id": "user-3",
                    "anomaly_score": 0.84,
                    "is_anomalous": True,
                    "risk_level": "critical",
                },
                {
                    "user_id": "user-4",
                    "anomaly_score": 0.52,
                    "is_anomalous": True,
                    "risk_level": "medium",
                },
            ]
        )


class FakeEngagementModel:
    def __init__(self, _pipeline):
        self.current_version = "test-version"

    def predict_engagement(self, _session, user_ids=None, return_top_k=100):
        return pd.DataFrame(
            [
                {
                    "user_id": "user-5",
                    "predicted_engagement": 0.93,
                    "engagement_level": "high",
                },
                {
                    "user_id": "user-6",
                    "predicted_engagement": 0.41,
                    "engagement_level": "medium",
                },
            ]
        )


def load_serve_module(monkeypatch, churn_model_cls=FakeChurnModel):
    fake_core = types.ModuleType("ml_pipeline.core")
    fake_core.MLPipeline = FakePipeline
    fake_core.tracer = FakeTracer()

    fake_churn = types.ModuleType("ml_pipeline.churn_model")
    fake_churn.ChurnModel = churn_model_cls

    fake_anomaly = types.ModuleType("ml_pipeline.anomaly_model")
    fake_anomaly.AnomalyDetector = FakeAnomalyDetector

    fake_engagement = types.ModuleType("ml_pipeline.engagement_model")
    fake_engagement.EngagementModel = FakeEngagementModel

    fake_monitoring = types.ModuleType("ml_pipeline.monitoring")
    fake_monitoring.PredictionMonitor = FakePredictionMonitor

    monkeypatch.setitem(sys.modules, "ml_pipeline.core", fake_core)
    monkeypatch.setitem(sys.modules, "ml_pipeline.churn_model", fake_churn)
    monkeypatch.setitem(sys.modules, "ml_pipeline.anomaly_model", fake_anomaly)
    monkeypatch.setitem(sys.modules, "ml_pipeline.engagement_model", fake_engagement)
    monkeypatch.setitem(sys.modules, "ml_pipeline.monitoring", fake_monitoring)

    sys.modules.pop("ml_pipeline.serve", None)

    import sqlalchemy
    import redis

    monkeypatch.setattr(sqlalchemy, "create_engine", lambda *_args, **_kwargs: FakeEngine())
    monkeypatch.setattr(redis, "from_url", lambda *_args, **_kwargs: FakeRedisClient())

    serve = importlib.import_module("ml_pipeline.serve")
    serve.SessionLocal = lambda: FakeSession()
    return serve


def test_metrics_endpoint_returns_prometheus_payload(monkeypatch):
    serve = load_serve_module(monkeypatch)

    client = TestClient(serve.app)
    response = client.get("/metrics")

    assert response.status_code == 200
    assert "text/plain" in response.headers["content-type"]
    assert "# HELP" in response.text


def test_predict_churn_records_prediction_metrics(monkeypatch):
    serve = load_serve_module(monkeypatch)

    client = TestClient(serve.app)
    response = client.post(
        "/api/v1/predict/churn",
        headers={"authorization": "Bearer test-token"},
        json={"user_ids": ["user-1", "user-2"]},
    )

    assert response.status_code == 200
    payload = response.json()
    assert len(payload) == 2
    assert serve.prediction_monitor.calls == [
        {
            "model_id": "churn_prediction",
            "prediction": 0.91,
            "confidence": 0.91,
            "latency_ms": serve.prediction_monitor.calls[0]["latency_ms"],
            "user_id": "user-1",
            "error": None,
        },
        {
            "model_id": "churn_prediction",
            "prediction": 0.27,
            "confidence": 0.27,
            "latency_ms": serve.prediction_monitor.calls[1]["latency_ms"],
            "user_id": "user-2",
            "error": None,
        },
    ]
    assert serve.prediction_monitor.calls[0]["latency_ms"] >= 0
    assert serve.prediction_monitor.calls[1]["latency_ms"] >= 0


def test_predict_anomalies_records_prediction_metrics(monkeypatch):
    serve = load_serve_module(monkeypatch)

    client = TestClient(serve.app)
    response = client.post(
        "/api/v1/predict/anomalies",
        headers={"authorization": "Bearer test-token"},
        json={"include_top_k": 2},
    )

    assert response.status_code == 200
    payload = response.json()
    assert len(payload) == 2
    assert serve.prediction_monitor.calls == [
        {
            "model_id": "anomaly_detection",
            "prediction": 0.84,
            "confidence": 0.84,
            "latency_ms": serve.prediction_monitor.calls[0]["latency_ms"],
            "user_id": "user-3",
            "error": None,
        },
        {
            "model_id": "anomaly_detection",
            "prediction": 0.52,
            "confidence": 0.52,
            "latency_ms": serve.prediction_monitor.calls[1]["latency_ms"],
            "user_id": "user-4",
            "error": None,
        },
    ]
    assert serve.prediction_monitor.calls[0]["latency_ms"] >= 0
    assert serve.prediction_monitor.calls[1]["latency_ms"] >= 0


def test_predict_engagement_records_prediction_metrics(monkeypatch):
    serve = load_serve_module(monkeypatch)

    client = TestClient(serve.app)
    response = client.post(
        "/api/v1/predict/engagement",
        headers={"authorization": "Bearer test-token"},
        json={"user_ids": ["user-5", "user-6"], "include_top_k": 2},
    )

    assert response.status_code == 200
    payload = response.json()
    assert len(payload) == 2
    assert serve.prediction_monitor.calls == [
        {
            "model_id": "engagement_prediction",
            "prediction": 0.93,
            "confidence": 0.93,
            "latency_ms": serve.prediction_monitor.calls[0]["latency_ms"],
            "user_id": "user-5",
            "error": None,
        },
        {
            "model_id": "engagement_prediction",
            "prediction": 0.41,
            "confidence": 0.41,
            "latency_ms": serve.prediction_monitor.calls[1]["latency_ms"],
            "user_id": "user-6",
            "error": None,
        },
    ]
    assert serve.prediction_monitor.calls[0]["latency_ms"] >= 0
    assert serve.prediction_monitor.calls[1]["latency_ms"] >= 0


def test_predict_churn_records_error_metrics_on_failure(monkeypatch):
    serve = load_serve_module(monkeypatch, churn_model_cls=FailingChurnModel)

    client = TestClient(serve.app)
    response = client.post(
        "/api/v1/predict/churn",
        headers={"authorization": "Bearer test-token"},
        json={"user_ids": ["user-1"]},
    )

    assert response.status_code == 500
    assert response.json()["detail"] == "synthetic churn failure"
    assert serve.prediction_monitor.calls == [
        {
            "model_id": "churn_prediction",
            "prediction": "error",
            "confidence": None,
            "latency_ms": serve.prediction_monitor.calls[0]["latency_ms"],
            "user_id": None,
            "error": "synthetic churn failure",
        }
    ]
    assert serve.prediction_monitor.calls[0]["latency_ms"] >= 0


def test_health_endpoint_returns_healthy(monkeypatch):
    serve = load_serve_module(monkeypatch)

    client = TestClient(serve.app)
    response = client.get("/health")

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "healthy"
    assert payload["database"] == "healthy"
    assert payload["cache"] == "healthy"
    assert payload["models"]["churn_prediction"]["version"] == "test-version"
    assert payload["models"]["anomaly_detection"]["version"] == "test-version"
    assert payload["models"]["engagement_prediction"]["version"] == "test-version"


def test_predict_all_returns_combined_predictions(monkeypatch):
    serve = load_serve_module(monkeypatch)

    client = TestClient(serve.app)
    response = client.post(
        "/api/v1/predict/all",
        headers={"authorization": "Bearer test-token"},
        json={"user_ids": ["user-1", "user-2"]},
    )

    assert response.status_code == 200
    payload = response.json()
    # Fake models return: churn->user-1,user-2  anomaly->user-3,user-4  engagement->user-5,user-6
    assert payload["count"] == 6
    user_ids = {p["user_id"] for p in payload["predictions"]}
    assert {"user-1", "user-2", "user-3", "user-4", "user-5", "user-6"} == user_ids
    # Users in churn model have churn data; others have None
    user1 = next(p for p in payload["predictions"] if p["user_id"] == "user-1")
    assert user1["churn"]["risk"] == 0.91
    user3 = next(p for p in payload["predictions"] if p["user_id"] == "user-3")
    assert user3["anomaly"]["is_anomalous"] is True
    user5 = next(p for p in payload["predictions"] if p["user_id"] == "user-5")
    assert user5["engagement"]["level"] == "high"