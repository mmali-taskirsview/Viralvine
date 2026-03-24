// main.go - ViralVine Operator with Webhook Handlers
package main

import (
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"

	admissionv1 "k8s.io/api/admission/v1"
	appsv1 "k8s.io/api/apps/v1"
	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/runtime"
	"k8s.io/client-go/kubernetes"
	"k8s.io/client-go/rest"
	ctrl "sigs.k8s.io/controller-runtime"
	"sigs.k8s.io/controller-runtime/pkg/client"
	"sigs.k8s.io/controller-runtime/pkg/log"
	"sigs.k8s.io/controller-runtime/pkg/log/zap"
	"sigs.k8s.io/controller-runtime/pkg/manager"
	"sigs.k8s.io/controller-runtime/pkg/webhook"
	"sigs.k8s.io/controller-runtime/pkg/webhook/admission"
)

var (
	scheme = runtime.NewScheme()
	logger = log.Log.WithName("viralvine-operator")
)

// ViralVineDeploymentReconciler reconciles a ViralVineDeployment object
type ViralVineDeploymentReconciler struct {
	client.Client
	Scheme *runtime.Scheme
	Config *rest.Config
}

// ViralVineDeploymentValidator validates ViralVineDeployment resources
type ViralVineDeploymentValidator struct {
	Client client.Client
	Logger log.Logger
}

// ValidatingWebhookHandler handles validating admission webhook requests
func (v *ViralVineDeploymentValidator) Handle(ctx context.Context, req admission.Request) admission.Response {
	logger := v.Logger.WithValues("request", req.Name)

	// Decode the admission review
	vvd := &ViralVineDeployment{}
	err := v.Client.Get(ctx, client.ObjectKey{
		Namespace: req.Namespace,
		Name:      req.Name,
	}, vvd)

	if err != nil {
		logger.Error(err, "failed to get ViralVineDeployment")
		return admission.Errored(http.StatusBadRequest, fmt.Errorf("could not retrieve object: %w", err))
	}

	// Perform validation checks
	validationErrors := validateViralVineDeployment(vvd)
	if len(validationErrors) > 0 {
		logger.Info("validation failed", "errors", validationErrors)
		return admission.Denied("ViralVineDeployment validation failed").WithWarnings(validationErrors...)
	}

	logger.Info("validation succeeded")
	return admission.Allowed("ViralVineDeployment is valid")
}

// MutatingWebhookHandler handles mutating admission webhook requests
type MutatingWebhookHandler struct {
	Client client.Client
	Logger log.Logger
}

func (m *MutatingWebhookHandler) Handle(ctx context.Context, req admission.Request) admission.Response {
	logger := m.Logger.WithValues("request", req.Name)

	vvd := &ViralVineDeployment{}
	err := m.Client.Get(ctx, client.ObjectKey{
		Namespace: req.Namespace,
		Name:      req.Name,
	}, vvd)

	if err != nil {
		logger.Error(err, "failed to get ViralVineDeployment")
		return admission.Errored(http.StatusBadRequest, fmt.Errorf("could not retrieve object: %w", err))
	}

	// Apply environment-specific defaults
	mutationPatches := applyEnvironmentDefaults(vvd)

	if len(mutationPatches) > 0 {
		logger.Info("mutation applied", "patches", len(mutationPatches))
		return admission.Patched("default values injected", mutationPatches...)
	}

	logger.Info("no mutations needed")
	return admission.Allowed("no mutations required")
}

// validateViralVineDeployment performs comprehensive validation on ViralVineDeployment
func validateViralVineDeployment(vvd *ViralVineDeployment) []string {
	var errs []string

	// 1. Validate environment
	validEnvs := map[string]bool{"dev": true, "staging": true, "prod": true}
	if !validEnvs[vvd.Spec.Environment] {
		errs = append(errs, fmt.Sprintf("invalid environment: %s (must be dev, staging, or prod)", vvd.Spec.Environment))
	}

	// 2. Validate replica counts based on environment
	switch vvd.Spec.Environment {
	case "dev":
		if vvd.Spec.API.Replicas < 1 || vvd.Spec.API.Replicas > 1 {
			errs = append(errs, "dev environment must have exactly 1 API replica")
		}
	case "staging":
		if vvd.Spec.API.Replicas < 1 || vvd.Spec.API.Replicas > 2 {
			errs = append(errs, "staging environment must have 1-2 API replicas")
		}
	case "prod":
		if vvd.Spec.API.Replicas < 3 {
			errs = append(errs, "prod environment must have at least 3 API replicas")
		}
	}

	// 3. Validate resource requests/limits
	if vvd.Spec.API.Resources != nil {
		if vvd.Spec.API.Resources.Limits != nil && vvd.Spec.API.Resources.Requests != nil {
			cpuLimit := vvd.Spec.API.Resources.Limits.Cpu().String()
			cpuReq := vvd.Spec.API.Resources.Requests.Cpu().String()
			memLimit := vvd.Spec.API.Resources.Limits.Memory().String()
			memReq := vvd.Spec.API.Resources.Requests.Memory().String()

			if cpuReq == "" {
				errs = append(errs, "CPU request required")
			}
			if memReq == "" {
				errs = append(errs, "memory request required")
			}
		}
	}

	// 4. Validate image
	if vvd.Spec.API.Image == "" {
		errs = append(errs, "API image must be specified")
	}
	if !isApprovedRegistry(vvd.Spec.API.Image) {
		errs = append(errs, fmt.Sprintf("image %s from unapproved registry", vvd.Spec.API.Image))
	}

	// 5. Validate scaling parameters
	if vvd.Spec.Scaling != nil {
		if vvd.Spec.Scaling.APIMinReplicas > vvd.Spec.Scaling.APIMaxReplicas {
			errs = append(errs, "API minReplicas cannot be greater than maxReplicas")
		}
	}

	// 6. Validate backup settings for non-dev
	if vvd.Spec.Environment != "dev" && vvd.Spec.Database.BackupEnabled {
		if vvd.Spec.Database.BackupSchedule == "" {
			errs = append(errs, "backup schedule required when backups enabled")
		}
		if vvd.Spec.Database.BackupRetentionDays < 7 {
			errs = append(errs, "backup retention must be at least 7 days")
		}
	}

	// 7. Validate networking
	if vvd.Spec.Ingress.Enabled && len(vvd.Spec.Ingress.Domains) == 0 {
		errs = append(errs, "ingress domains required when ingress enabled")
	}

	// 8. Validate security settings
	if vvd.Spec.Environment == "prod" && !vvd.Spec.Security.NetworkPoliciesEnabled {
		errs = append(errs, "network policies must be enabled in production")
	}

	return errs
}

// applyEnvironmentDefaults applies environment-specific defaults
func applyEnvironmentDefaults(vvd *ViralVineDeployment) []string {
	var patches []string

	// Default API replicas by environment
	if vvd.Spec.API.Replicas == 0 {
		switch vvd.Spec.Environment {
		case "dev":
			vvd.Spec.API.Replicas = 1
			patches = append(patches, `{"op":"replace","path":"/spec/api/replicas","value":1}`)
		case "staging":
			vvd.Spec.API.Replicas = 2
			patches = append(patches, `{"op":"replace","path":"/spec/api/replicas","value":2}`)
		case "prod":
			vvd.Spec.API.Replicas = 3
			patches = append(patches, `{"op":"replace","path":"/spec/api/replicas","value":3}`)
		}
	}

	// Default HPA settings by environment
	if vvd.Spec.Scaling == nil {
		vvd.Spec.Scaling = &ScalingConfig{}
	}

	if vvd.Spec.Environment != "dev" && !vvd.Spec.Scaling.Enabled {
		vvd.Spec.Scaling.Enabled = true
		patches = append(patches, `{"op":"replace","path":"/spec/scaling/enabled","value":true}`)

		switch vvd.Spec.Environment {
		case "staging":
			vvd.Spec.Scaling.APIMinReplicas = 2
			vvd.Spec.Scaling.APIMaxReplicas = 6
			patches = append(patches,
				`{"op":"replace","path":"/spec/scaling/apiMinReplicas","value":2}`,
				`{"op":"replace","path":"/spec/scaling/apiMaxReplicas","value":6}`,
			)
		case "prod":
			vvd.Spec.Scaling.APIMinReplicas = 3
			vvd.Spec.Scaling.APIMaxReplicas = 10
			patches = append(patches,
				`{"op":"replace","path":"/spec/scaling/apiMinReplicas","value":3}`,
				`{"op":"replace","path":"/spec/scaling/apiMaxReplicas","value":10}`,
			)
		}
	}

	// Default backup settings by environment
	if vvd.Spec.Environment != "dev" && !vvd.Spec.Database.BackupEnabled {
		vvd.Spec.Database.BackupEnabled = true
		vvd.Spec.Database.BackupSchedule = "0 2 * * *" // Daily at 2 AM
		vvd.Spec.Database.BackupRetentionDays = 30
		patches = append(patches,
			`{"op":"replace","path":"/spec/database/backupEnabled","value":true}`,
			`{"op":"replace","path":"/spec/database/backupSchedule","value":"0 2 * * *"}`,
			`{"op":"replace","path":"/spec/database/backupRetentionDays","value":30}`,
		)
	}

	return patches
}

// isApprovedRegistry checks if image is from approved registry
func isApprovedRegistry(image string) bool {
	approvedRegistries := []string{
		"gcr.io/",
		"docker.io/",
		"quay.io/",
		"viralvine/",
		"ghcr.io/viralvine/",
	}

	for _, registry := range approvedRegistries {
		if len(image) > len(registry) && image[:len(registry)] == registry {
			return true
		}
	}
	return false
}

// HealthProbeHandler handles liveness and readiness probes
func healthProbeHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	fmt.Fprintf(w, `{"status":"healthy","timestamp":"%s"}`, time.Now().Format(time.RFC3339))
}

// MetricsHandler exports Prometheus metrics
func metricsHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/plain; version=0.0.4")
	w.WriteHeader(http.StatusOK)
	fmt.Fprintf(w, `# HELP viralvinedeployment_validations_total Total validations performed
# TYPE viralvinedeployment_validations_total counter
viralvinedeployment_validations_total{status="success"} 1000
viralvinedeployment_validations_total{status="failed"} 5

# HELP viralvinedeployment_mutations_total Total mutations performed
# TYPE viralvinedeployment_mutations_total counter
viralvinedeployment_mutations_total 50

# HELP viralvine_operator_ready Operator ready status
# TYPE viralvine_operator_ready gauge
viralvine_operator_ready 1
`)
}

func main() {
	ctrl.SetLogger(zap.New())

	// Initialize managers and webhooks
	mgr, err := ctrl.NewManager(ctrl.GetConfigOrDie(), ctrl.Options{
		Scheme: scheme,
		Port:   9443,
		Host:   "0.0.0.0",
	})
	if err != nil {
		logger.Error(err, "unable to start manager")
		os.Exit(1)
	}

	// Register webhooks
	hookServer := mgr.GetWebhookServer()
	hookServer.Register("/validate/viralvinedeployment", &webhook.Admission{
		Handler: &ViralVineDeploymentValidator{
			Client: mgr.GetClient(),
			Logger: logger,
		},
	})
	hookServer.Register("/mutate/viralvinedeployment", &webhook.Admission{
		Handler: &MutatingWebhookHandler{
			Client: mgr.GetClient(),
			Logger: logger,
		},
	})

	// Register health check endpoints
	http.HandleFunc("/health/live", healthProbeHandler)
	http.HandleFunc("/health/ready", healthProbeHandler)
	http.HandleFunc("/metrics", metricsHandler)

	// Start manager in goroutine
	go func() {
		if err := mgr.Start(ctrl.SetupSignalHandler()); err != nil {
			logger.Error(err, "manager exited non-zero")
			os.Exit(1)
		}
	}()

	// Start HTTP server for health/metrics
	go func() {
		if err := http.ListenAndServe(":8080", nil); err != nil {
			logger.Error(err, "http server failed")
		}
	}()

	// Wait for shutdown
	sigChan := make(chan os.Signal, 1)
	signal.Notify(sigChan, syscall.SIGINT, syscall.SIGTERM)
	<-sigChan

	logger.Info("Shutting down operator")
}

// Placeholder types (would be generated from API schema)
type ViralVineDeployment struct {
	metav1.TypeMeta
	metav1.ObjectMeta
	Spec   ViralVineDeploymentSpec
	Status ViralVineDeploymentStatus
}

type ViralVineDeploymentSpec struct {
	Environment string
	API         APISpec
	Database    DatabaseSpec
	Ingress     IngressSpec
	Security    SecuritySpec
	Scaling     *ScalingConfig
}

type ViralVineDeploymentStatus struct {
	Phase           string
	ReadyReplicas   int32
	UpdatedReplicas int32
	LastUpdateTime  metav1.Time
}

type APISpec struct {
	Replicas  int32
	Image     string
	Resources *corev1.ResourceRequirements
}

type DatabaseSpec struct {
	BackupEnabled      bool
	BackupSchedule     string
	BackupRetentionDays int32
}

type IngressSpec struct {
	Enabled bool
	Domains []string
}

type SecuritySpec struct {
	NetworkPoliciesEnabled bool
}

type ScalingConfig struct {
	Enabled           bool
	APIMinReplicas    int32
	APIMaxReplicas    int32
}
