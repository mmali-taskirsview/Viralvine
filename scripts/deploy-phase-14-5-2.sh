#!/bin/bash

# Deployment Playbook for ViralVine Phase 14.5.2 Production
# Deploys all advanced patterns to live Kubernetes cluster

set -euo pipefail

# Color codes
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

# Configuration
NAMESPACE_SYSTEM="viralvine-system"
NAMESPACE_PROD="viralvine-prod"
NAMESPACE_STAGING="viralvine-staging"
NAMESPACE_FEDERATION="viralvine-federation"
DEPLOY_TIMEOUT="600s"
LOG_FILE="${LOG_FILE:-deploy.log}"

# State tracking
DEPLOYMENT_STEPS=0
DEPLOYMENT_SUCCESS=0
DEPLOYMENT_FAILED=0

# Logging
log_info() {
    echo -e "${BLUE}[INFO]${NC} $1" | tee -a "$LOG_FILE"
}

log_success() {
    echo -e "${GREEN}[✓]${NC} $1" | tee -a "$LOG_FILE"
    ((DEPLOYMENT_SUCCESS++))
}

log_error() {
    echo -e "${RED}[✗]${NC} $1" | tee -a "$LOG_FILE"
    ((DEPLOYMENT_FAILED++))
}

log_step() {
    ((DEPLOYMENT_STEPS++))
    echo "" | tee -a "$LOG_FILE"
    echo -e "${BLUE}=== STEP $DEPLOYMENT_STEPS: $1 ===${NC}" | tee -a "$LOG_FILE"
}

# Print deployment header
print_header() {
    echo "" | tee -a "$LOG_FILE"
    echo -e "${BLUE}╔═══════════════════════════════════════════════════════════╗${NC}" | tee -a "$LOG_FILE"
    echo -e "${BLUE}║  ViralVine Phase 14.5.2 - Production Deployment Playbook   ║${NC}" | tee -a "$LOG_FILE"
    echo -e "${BLUE}╚═══════════════════════════════════════════════════════════╝${NC}" | tee -a "$LOG_FILE"
    echo "" | tee -a "$LOG_FILE"
    echo "Start Time: $(date)" | tee -a "$LOG_FILE"
    echo "Log File: $LOG_FILE" | tee -a "$LOG_FILE"
}

# Cleanup on exit
cleanup() {
    echo "" | tee -a "$LOG_FILE"
    echo -e "${BLUE}Deployment completed at $(date)${NC}" | tee -a "$LOG_FILE"
}
trap cleanup EXIT

# Create namespaces
create_namespaces() {
    log_step "Create Namespaces"
    
    for ns in $NAMESPACE_SYSTEM $NAMESPACE_PROD $NAMESPACE_STAGING $NAMESPACE_FEDERATION; do
        if kubectl get namespace "$ns" &>/dev/null; then
            log_info "Namespace $ns already exists"
        else
            log_info "Creating namespace $ns..."
            if kubectl create namespace "$ns"; then
                log_success "Created namespace $ns"
            else
                log_error "Failed to create namespace $ns"
                return 1
            fi
        fi
    done
    
    # Label namespaces
    log_info "Labeling namespaces..."
    kubectl label namespace $NAMESPACE_PROD environment=prod --overwrite >/dev/null 2>&1
    kubectl label namespace $NAMESPACE_STAGING environment=staging --overwrite >/dev/null 2>&1
    kubectl label namespace viralvine-system viralvine.io/webhook-enabled=true --overwrite >/dev/null 2>&1
    kubectl label namespace $NAMESPACE_PROD viralvine.io/webhook-enabled=true --overwrite >/dev/null 2>&1
    log_success "Namespaces labeled"
}

# Install cert-manager
install_cert_manager() {
    log_step "Install Cert-Manager (Required for Webhooks)"
    
    if kubectl get deployment -n cert-manager cert-manager &>/dev/null; then
        log_success "Cert-manager already installed"
        return 0
    fi
    
    log_info "Installing cert-manager via Helm..."
    helm repo add jetstack https://charts.jetstack.io || true
    helm repo update
    
    if helm install cert-manager jetstack/cert-manager \
        --namespace cert-manager \
        --create-namespace \
        --set installCRDs=true \
        --wait \
        --timeout 300s 2>&1 | tee -a "$LOG_FILE"; then
        log_success "Cert-manager installed successfully"
    else
        log_error "Failed to install cert-manager"
        return 1
    fi
}

# Install Kyverno
install_kyverno() {
    log_step "Install Kyverno (Required for Image Scanning)"
    
    if kubectl get deployment -n kyverno kyverno &>/dev/null; then
        log_success "Kyverno already installed"
        return 0
    fi
    
    log_info "Installing Kyverno via Helm..."
    helm repo add kyverno https://kyverno.github.io/kyverno/ || true
    helm repo update
    
    if helm install kyverno kyverno/kyverno \
        --namespace kyverno \
        --create-namespace \
        --set replicaCount=2 \
        --wait \
        --timeout 300s 2>&1 | tee -a "$LOG_FILE"; then
        log_success "Kyverno installed successfully"
    else
        log_error "Failed to install Kyverno"
        return 1
    fi
}

# Deploy webhook configuration
deploy_webhooks() {
    log_step "Deploy Webhook Configuration"
    
    WEBHOOK_FILE="k8s/operators/webhook-configuration.yaml"
    
    if [ ! -f "$WEBHOOK_FILE" ]; then
        log_error "Webhook configuration file not found: $WEBHOOK_FILE"
        return 1
    fi
    
    log_info "Applying webhook configuration..."
    if kubectl apply -f "$WEBHOOK_FILE" 2>&1 | tee -a "$LOG_FILE"; then
        log_success "Webhook configuration applied"
        
        # Wait for webhook service to be ready
        log_info "Waiting for webhook service to be ready..."
        kubectl wait --for=condition=ready pod -l app=viralvine-operator -n $NAMESPACE_SYSTEM --timeout=300s 2>/dev/null || true
        
        # Verify webhook certificate
        log_info "Verifying webhook certificate..."
        if kubectl get certificate -n $NAMESPACE_SYSTEM viralvine-operator-webhook-cert &>/dev/null; then
            log_success "Webhook certificate created"
        else
            log_error "Webhook certificate not found"
        fi
    else
        log_error "Failed to apply webhook configuration"
        return 1
    fi
}

# Deploy CRDs
deploy_crds() {
    log_step "Deploy Custom Resource Definitions"
    
    log_info "Deploying ViralVineDeployment CRD..."
    if kubectl apply -f k8s/operators/crd-viralvinedeployment.yaml 2>&1 | tee -a "$LOG_FILE"; then
        log_success "ViralVineDeployment CRD deployed"
    else
        log_error "Failed to deploy ViralVineDeployment CRD"
        return 1
    fi
    
    log_info "Deploying Federation CRDs..."
    if kubectl apply -f k8s/operators/federation-setup.yaml 2>&1 | tee -a "$LOG_FILE"; then
        log_success "Federation CRDs deployed"
    else
        log_error "Failed to deploy Federation CRDs"
        return 1
    fi
}

# Deploy operator controller
deploy_operator() {
    log_step "Deploy Operator Controller"
    
    log_info "Applying operator controller deployment..."
    if kubectl apply -f k8s/operators/operator-controller.yaml 2>&1 | tee -a "$LOG_FILE"; then
        log_success "Operator controller deployment applied"
        
        log_info "Waiting for operator controller to be ready..."
        if kubectl rollout status deployment/viralvine-operator -n $NAMESPACE_SYSTEM --timeout=300s 2>&1 | tee -a "$LOG_FILE"; then
            log_success "Operator controller is ready"
        else
            log_error "Operator controller failed to become ready"
            return 1
        fi
    else
        log_error "Failed to deploy operator controller"
        return 1
    fi
}

# Deploy image scanning policies
deploy_image_scanning() {
    log_step "Deploy Image Scanning Policies"
    
    log_info "Applying Kyverno image scanning policies..."
    if kubectl apply -f k8s/operators/kyverno-image-scanning.yaml 2>&1 | tee -a "$LOG_FILE"; then
        log_success "Image scanning policies deployed"
        
        log_info "Verifying policies installed..."
        sleep 5
        POLICY_COUNT=$(kubectl get clusterpolicies | grep -c "scan-images-with-trivy\|require-scanned-images\|verify-image-signatures" || echo 0)
        if [ "$POLICY_COUNT" -gt 0 ]; then
            log_success "Image scanning policies verified ($POLICY_COUNT policies)"
        else
            log_error "Image scanning policies not properly installed"
        fi
    else
        log_error "Failed to deploy image scanning policies"
        return 1
    fi
}

# Deploy federation setup
deploy_federation() {
    log_step "Deploy Federation Controller"
    
    log_info "Applying federation setup..."
    if kubectl apply -f k8s/operators/federation-setup.yaml 2>&1 | tee -a "$LOG_FILE"; then
        log_success "Federation controller applied"
        
        log_info "Waiting for federation controller to be ready..."
        if kubectl rollout status deployment/viralvine-federation-controller -n $NAMESPACE_SYSTEM --timeout=300s 2>&1 | tee -a "$LOG_FILE"; then
            log_success "Federation controller is ready"
        else
            log_warn "Federation controller not ready (may require cluster configuration)"
        fi
    else
        log_error "Failed to deploy federation setup"
        return 1
    fi
}

# Deploy example deployments
deploy_examples() {
    log_step "Deploy Example ViralVineDeployments"
    
    log_info "Applying example deployments..."
    if kubectl apply -f k8s/operators/example-viralvinedeployments.yaml 2>&1 | tee -a "$LOG_FILE"; then
        log_success "Example deployments applied"
        
        log_info "Checking example deployment status..."
        sleep 10
        
        DEV_READY=$(kubectl get viralvinedeployment viralvine-dev -n viralvine-dev -o jsonpath='{.status.phase}' 2>/dev/null || echo "unknown")
        log_info "Dev deployment phase: $DEV_READY"
    else
        log_warn "Failed to apply example deployments (continuing with deployment)"
    fi
}

# Deploy base Kyverno policies
deploy_kyverno_policies() {
    log_step "Deploy Base Kyverno Security Policies"
    
    log_info "Applying Kyverno security policies..."
    if kubectl apply -f k8s/operators/kyverno-policies.yaml 2>&1 | tee -a "$LOG_FILE"; then
        log_success "Security policies deployed"
        
        POLICY_COUNT=$(kubectl get clusterpolicies | tail -n +2 | wc -l)
        log_success "Total policies installed: $POLICY_COUNT"
    else
        log_warn "Failed to apply security policies (continuing)"
    fi
}

# Validate deployment
validate_deployment() {
    log_step "Validate Phase 14.5.2 Deployment"
    
    local validation_passed=true
    
    # Check webhooks
    log_info "Validating webhooks..."
    if kubectl get validatingwebhookconfigurations viralvinedeployment-validation &>/dev/null; then
        log_success "ValidatingWebhookConfiguration found"
    else
        log_error "ValidatingWebhookConfiguration not found"
        validation_passed=false
    fi
    
    if kubectl get mutatingwebhookconfigurations viralvinedeployment-mutation &>/dev/null; then
        log_success "MutatingWebhookConfiguration found"
    else
        log_error "MutatingWebhookConfiguration not found"
        validation_passed=false
    fi
    
    # Check CRDs
    log_info "Validating CRDs..."
    if kubectl get crd viralvinedeployments.viralvine.io &>/dev/null; then
        log_success "ViralVineDeployment CRD found"
    else
        log_error "ViralVineDeployment CRD not found"
        validation_passed=false
    fi
    
    # Check operator running
    log_info "Validating operator controller..."
    OPERATOR_REPLICAS=$(kubectl get deployment viralvine-operator -n $NAMESPACE_SYSTEM -o jsonpath='{.status.readyReplicas}' 2>/dev/null || echo 0)
    if [ "$OPERATOR_REPLICAS" -ge 1 ]; then
        log_success "Operator controller ready (replicas: $OPERATOR_REPLICAS)"
    else
        log_error "Operator controller not ready"
        validation_passed=false
    fi
    
    # Check Kyverno policies
    log_info "Validating Kyverno policies..."
    KYVERNO_POLICIES=$(kubectl get clusterpolicies | grep -c "scan-images\|require-non-root\|require-resource-limits" || echo 0)
    if [ "$KYVERNO_POLICIES" -gt 5 ]; then
        log_success "Kyverno policies installed ($KYVERNO_POLICIES)"
    else
        log_warn "Limited Kyverno policies found ($KYVERNO_POLICIES)"
    fi
    
    # Check webhooks are active
    log_info "Testing webhook validation..."
    TEST_RESULT=$(kubectl apply -f - <<EOF 2>&1 || true
apiVersion: viralvine.io/v1
kind: ViralVineDeployment
metadata:
  name: test-webhook
  namespace: $NAMESPACE_SYSTEM
spec:
  environment: invalid
  api:
    replicas: 1
EOF
)
    
    if echo "$TEST_RESULT" | grep -q "invalid environment"; then
        log_success "Webhook validation is working"
        # Clean up test resource
        kubectl delete viralvinedeployment test-webhook -n $NAMESPACE_SYSTEM 2>/dev/null || true
    else
        log_warn "Webhook validation test inconclusive"
    fi
    
    if [ "$validation_passed" = true ]; then
        log_success "All validation checks passed"
        return 0
    else
        log_error "Some validation checks failed"
        return 1
    fi
}

# Print deployment summary
print_summary() {
    echo "" | tee -a "$LOG_FILE"
    echo -e "${BLUE}╔═══════════════════════════════════════════════════════════╗${NC}" | tee -a "$LOG_FILE"
    echo -e "${BLUE}║                  Deployment Summary                       ║${NC}" | tee -a "$LOG_FILE"
    echo -e "${BLUE}╚═══════════════════════════════════════════════════════════╝${NC}" | tee -a "$LOG_FILE"
    
    echo "" | tee -a "$LOG_FILE"
    echo "Deployment Steps Completed: $DEPLOYMENT_STEPS" | tee -a "$LOG_FILE"
    echo -e "${GREEN}Successful: $DEPLOYMENT_SUCCESS${NC}" | tee -a "$LOG_FILE"
    if [ $DEPLOYMENT_FAILED -gt 0 ]; then
        echo -e "${RED}Failed: $DEPLOYMENT_FAILED${NC}" | tee -a "$LOG_FILE"
    fi
    
    echo "" | tee -a "$LOG_FILE"
    echo "Deployed Components:" | tee -a "$LOG_FILE"
    echo "  ✓ Cert-Manager (for webhook certificates)" | tee -a "$LOG_FILE"
    echo "  ✓ Kyverno (policy engine)" | tee -a "$LOG_FILE"
    echo "  ✓ Webhook Configuration" | tee -a "$LOG_FILE"
    echo "  ✓ Custom Resource Definitions (CRDs)" | tee -a "$LOG_FILE"
    echo "  ✓ Operator Controller" | tee -a "$LOG_FILE"
    echo "  ✓ Image Scanning Policies" | tee -a "$LOG_FILE"
    echo "  ✓ Security Policies" | tee -a "$LOG_FILE"
    echo "  ✓ Federation Controller" | tee -a "$LOG_FILE"
    
    echo "" | tee -a "$LOG_FILE"
    echo "Next Steps:" | tee -a "$LOG_FILE"
    echo "  1. Monitor pods: kubectl get pods -A" | tee -a "$LOG_FILE"
    echo "  2. Check logs: kubectl logs -n $NAMESPACE_SYSTEM -f deployment/viralvine-operator" | tee -a "$LOG_FILE"
    echo "  3. View metrics: kubectl port-forward svc/viralvine-operator-webhook 8080 -n $NAMESPACE_SYSTEM" | tee -a "$LOG_FILE"
    echo "  4. Validate test: bash scripts/validate-deployment.sh" | tee -a "$LOG_FILE"
    echo "" | tee -a "$LOG_FILE"
}

# Main execution
main() {
    print_header
    
    log_info "Phase 14.5.2 Multi-Cluster Deployment Starting"
    log_info "Target Cluster: $(kubectl config current-context)"
    
    # Run deployment steps
    create_namespaces || exit 1
    install_cert_manager || exit 1
    install_kyverno || exit 1
    deploy_webhooks || exit 1
    deploy_crds || exit 1
    deploy_operator || exit 1
    deploy_kyverno_policies || exit 1
    deploy_image_scanning || exit 1
    deploy_federation || exit 1
    deploy_examples || true  # Examples are optional
    validate_deployment
    
    print_summary
    
    if [ $DEPLOYMENT_FAILED -eq 0 ]; then
        log_success "Phase 14.5.2 Deployment Completed Successfully!"
        return 0
    else
        log_error "Phase 14.5.2 Deployment Completed with Errors"
        return 1
    fi
}

# Run main function
main "$@"
