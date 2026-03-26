"""
Online A/B Testing Framework for Model Evaluation

This module handles routing request traffic between the control model (heuristic/Phase 15)
and the variant models (Phase 16 ML), as well as logging the outcomes for statistical significance testing.
"""

import hashlib
import json
import logging
from typing import Dict, Any, List

logger = logging.getLogger(__name__)

class ABExperimentManager:
    def __init__(self):
        # We will load these experiments dynamically from a database or config map
        self.active_experiments = {
            "checkout_recommendations": {
                "control": "heuristic_v1",
                "variants": [
                    {"name": "ml_collaborative_filtering", "weight": 0.5},
                    {"name": "heuristic_v1", "weight": 0.5} # control gets remaining weight
                ],
                "active": True
            }
        }
        
    def _hash_to_bucket(self, user_id: str, experiment_name: str) -> float:
        """
        Create a deterministic 0.0 to 1.0 hash so the same user always gets the same experience.
        """
        combined = f"{user_id}_{experiment_name}".encode('utf-8')
        hex_hash = hashlib.md5(combined).hexdigest()
        # Convert first 8 hex characters to an integer, then divide by max to get [0, 1) float
        bucket = int(hex_hash[:8], 16) / 0xffffffff
        return bucket

    def assign_variant(self, user_id: str, experiment_name: str) -> str:
        """
        Determine which model variant a user should see for an A/B test.
        """
        if experiment_name not in self.active_experiments:
            return "control" # Fail safe to control
            
        experiment = self.active_experiments[experiment_name]
        
        if not experiment["active"]:
            return experiment["control"]
            
        bucket = self._hash_to_bucket(user_id, experiment_name)
        
        # Roll the dice against weights
        threshold = 0.0
        for variant in experiment["variants"]:
            threshold += variant["weight"]
            if bucket <= threshold:
                return variant["name"]
                
        return experiment["control"]

    def log_interaction(self, user_id: str, experiment_name: str, variant: str, event_type: str, value: float = 1.0):
        """
        Log that a user clicked or interacted with a recommendation.
        In production, this goes to Kafka/Postgres to calculate engagement, CTR, and MRR.
        """
        logger.info(f"A/B Event: user={user_id} exp={experiment_name} variant={variant} event={event_type} val={value}")
        # Implementation to insert into database analytics tables goes here

experiment_manager = ABExperimentManager()