#!/bin/bash

# Validation & Health Check Script for ViralVine Phase 14.5.2
# Run this post-deployment to verify all components are working

set -euo pipefail

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

# Counters
TESTS_PASSED=0
TESTS_FAILED=0
TESTS_SKIPPED=0

# Logging functions
log_info() {
    echo -e "${BLUE}[INFO]${NC} $1"
}

log_pass() {
    echo -e "${GREEN}[✓]${NC} $1"
    ((TESTS_PASSED++))
}

log_fail() {
    echo -e "${RED}[✗]${NC} $1"
    ((TESTS_FAILED++))
}

log_skip() {
    echo -e "${YELLOW}[⊘]${NC} $1"
    ((TESTS_SKIPPED++))
}

print_header() {
    echo ""
    echo -e "${BLUE}╔════════════════════════════════════════════════════════════╗${NC}"
    echo -e "${BLUE}║  ViralVine Phase 14.5.2 - Health Check & Validation        ║${NC}"
    echo -e "${BLUE}╚════════════════════════════════════════════════════════════╝${NC}"
    echo ""
}

# Test webhook functionality
test_webhooks() {
    echo -e "${BLUE}=== Webhook Tests ===${NC}"
    
    # Test 1: ValidatingWebhookConfiguration exists
    if kubectl get validatingwebhookconfigurations viralvinedeployment-validation &>/dev/null; then
        log_pass "ValidatingWebhookConfiguration exists"
    else
        log_fail "ValidatingWebhookConfiguration not found"
    fi
    
    # Test 2: MutatingWebhookConfiguration exists
    if kubectl get mutatingwebhookconfigurations viralvinedeployment-mutation &>/dev/null; then
        log_pass "MutatingWebhookConfiguration exists"
    else
        log_fail "MutatingWebhookConfiguration not found"
    fi
    
    # Test 3: Webhook service is active
    if kubectl get svc viralvine-operator-webhook -n viralvine-system &>/dev/null; then
        log_pass "Webhook service is active"
    else
        log_fail "Webhook service not found"
    fi
    
    # Test 4: Webhook certificate exists
    if kubectl get certificate -n viralvine-system viralvine-operator-webhook-cert &>/dev/null; then
        CERT_STATUS=$(kubectl get certificate -n viralvine-system viralvine-operator-webhook-cert -o jsonpath='{.status.conditions[?(@.type=="Ready")].status}' 2>/dev/null || echo "Unknown")
        if [ "$CERT_STATUS" = "True" ]; then
            log_pass "Webhook certificate is ready"
        else
            log_fail "Webhook certificate not ready: $CERT_STATUS"
        fi
    else
        log_fail "Webhook certificate not found"
    fi
    
    # Test 5: Webhook validation test
    log_info "Testing webhook validation with invalid deployment..."
    TEST_OUTPUT=$(kubectl apply -f - 2>&1 <<'EOF' || true
apiVersion: viralvine.io/v1
kind: ViralVineDeployment
metadata:
  name: validation-test
  namespace: viralvine-system
spec:
  environment: invalid-env
  api:
    replicas: 1
    image: gcr.io/viralvine/api:latest
EOF
)
    
    if echo "$TEST_OUTPUT" | grep -q "invalid environment"; then
        log_pass "Webhook validation rejected invalid environment"
    else
        log_fail "Webhook validation did not catch invalid environment"
    fi
    
    # Cleanup
    kubectl delete viralvinedeployment validation-test -n viralvine-system 2>/dev/null || true
}

# Test mutation functionality
test_mutations() {
    echo -e "${BLUE}=== Mutation Tests ===${NC}"
    
    log_info "Creating deployment for mutation testing..."
    
    MUTATION_TEST=$(kubectl apply -f - 2>&1 <<'EOF'
apiVersion: viralvine.io/v1
kind: ViralVineDeployment
metadata:
  name: mutation-test
  namespace: viralvine-prod
spec:
  environment: prod
  api:
    replicas: 0
    image: gcr.io/viralvine/api:latest
EOF
)
    
    if echo "$MUTATION_TEST" | grep -q "created"; then
        log_pass "Deployment created for mutation testing"
        
        # Wait for mutation
        sleep 2
        
        # Check if replicas were mutated
        REPLICAS=$(kubectl get viralvinedeployment mutation-test -n viralvine-prod -o jsonpath='{.spec.api.replicas}' 2>/dev/null || echo "0")
        if [ "$REPLICAS" = "3" ]; then
            log_pass "Replicas mutated from 0 to 3 (prod default)"
        else
            log_fail "Replicas not mutated correctly: $REPLICAS"
        fi
        
        # Check HPA enabled
        SCALING=$(kubectl get viralvinedeployment mutation-test -n viralvine-prod -o jsonpath='{.spec.scaling.enabled}' 2>/dev/null || echo "false")
        if [ "$SCALING" = "true" ]; then
            log_pass "Scaling automatically enabled"
        else
            log_fail "Scaling not enabled: $SCALING"
        fi
        
        # Cleanup
        kubectl delete viralvinedeployment mutation-test -n viralvine-prod 2>/dev/null || true
    else
        log_fail "Failed to create test deployment"
    fi
}

# Test CRDs
test_crds() {
    echo -e "${BLUE}=== CRD Tests ===${NC}"
    
    # Test 1: ViralVineDeployment CRD
    if kubectl get crd viralvinedeployments.viralvine.io &>/dev/null; then
        log_pass "ViralVineDeployment CRD exists"
    else
        log_fail "ViralVineDeployment CRD not found"
    fi
    
    # Test 2: ViralVineCluster CRD (federation)
    if kubectl get crd viralbineclusters.viralvine.io &>/dev/null; then
        log_pass "ViralVineCluster CRD exists"
    else
        log_skip "ViralVineCluster CRD not found (federation optional)"
    fi
    
    # Test 3: FederatedDeployment CRD (federation)
    if kubectl get crd federateddeployments.viralvine.io &>/dev/null; then
        log_pass "FederatedDeployment CRD exists"
    else
        log_skip "FederatedDeployment CRD not found (federation optional)"
    fi
}

# Test operator controller
test_operator() {
    echo -e "${BLUE}=== Operator Controller Tests ===${NC}"
    
    # Test 1: Deployment exists
    if kubectl get deployment viralvine-operator -n viralvine-system &>/dev/null; then
        log_pass "Operator deployment exists"
    else
        log_fail "Operator deployment not found"
        return 1
    fi
    
    # Test 2: Pod is running
    OPERATOR_READY=$(kubectl get deployment viralvine-operator -n viralvine-system -o jsonpath='{.status.readyReplicas}' 2>/dev/null || echo "0")
    if [ "$OPERATOR_READY" -gt 0 ]; then
        log_pass "Operator pods ready: $OPERATOR_READY/$OPERATOR_READY"
    else
        log_fail "Operator pods not ready"
    fi
    
    # Test 3: ServiceAccount exists
    if kubectl get serviceaccount viralvine-operator -n viralvine-system &>/dev/null; then
        log_pass "Operator ServiceAccount exists"
    else
        log_fail "Operator ServiceAccount not found"
    fi
    
    # Test 4: RBAC bindings
    if kubectl get clusterrolebinding viralvine-operator &>/dev/null; then
        log_pass "Operator ClusterRoleBinding configured"
    else
        log_fail "Operator ClusterRoleBinding not found"
    fi
}

# Test Kyverno
test_kyverno() {
    echo -e "${BLUE}=== Kyverno Policy Tests ===${NC}"
    
    # Test 1: Kyverno deployment
    if kubectl get deployment kyverno -n kyverno &>/dev/null; then
        KYVERNO_READY=$(kubectl get deployment kyverno -n kyverno -o jsonpath='{.status.readyReplicas}' 2>/dev/null || echo "0")
        if [ "$KYVERNO_READY" -gt 0 ]; then
            log_pass "Kyverno deployment ready"
        else
            log_fail "Kyverno pods not ready"
        fi
    else
        log_skip "Kyverno deployment not found"
        return 0
    fi
    
    # Test 2: Security policies
    SECURITY_POLICIES=$(kubectl get clusterpolicies | grep -c "require-non-root\|require-resource-limits\|disallow-privilege-escalation" || echo "0")
    if [ "$SECURITY_POLICIES" -gt 0 ]; then
        log_pass "Security policies deployed: $SECURITY_POLICIES"
    else
        log_fail "Security policies not found"
    fi
    
    # Test 3: Image scanning policies
    IMAGE_POLICIES=$(kubectl get clusterpolicies | grep -c "scan-images-with-trivy\|require-scanned-images\|verify-image-signatures" || echo "0")
    if [ "$IMAGE_POLICIES" -gt 0 ]; then
        log_pass "Image scanning policies deployed: $IMAGE_POLICIES"
    else
        log_fail "Image scanning policies not found"
    fi
}

# Test image scanning
test_image_scanning() {
    echo -e "${BLUE}=== Image Scanning Tests ===${NC}"
    
    # Test 1: Image scan config exists
    if kubectl get configmap image-scan-config -n kyverno &>/dev/null; then
        log_pass "Image scan configuration exists"
    else
        log_skip "Image scan configuration not found"
        return 0
    fi
    
    # Test 2: Scan thresholds configured
    PROD_CRITICAL=$(kubectl get configmap image-scan-config -n kyverno -o jsonpath='{.data.prod-critical-threshold}' 2>/dev/null || echo "unknown")
    if [ "$PROD_CRITICAL" = "0" ]; then
        log_pass "Production critical vulnerability threshold set to 0"
    else
        log_fail "Production threshold not properly configured: $PROD_CRITICAL"
    fi
}

# Test federation
test_federation() {
    echo -e "${BLUE}=== Federation Tests ===${NC}"
    
    # Test 1: Federation controller
    if kubectl get deployment viralvine-federation-controller -n viralvine-system &>/dev/null; then
        FED_READY=$(kubectl get deployment viralvine-federation-controller -n viralvine-system -o jsonpath='{.status.readyReplicas}' 2>/dev/null || echo "0")
        if [ "$FED_READY" -gt 0 ]; then
            log_pass "Federation controller ready: $FED_READY/$FED_READY"
        else
            log_fail "Federation controller pods not ready"
        fi
    else
        log_skip "Federation controller not deployed"
        return 0
    fi
    
    # Test 2: Federation ServiceAccount
    if kubectl get serviceaccount viralvine-federation-controller -n viralvine-system &>/dev/null; then
        log_pass "Federation ServiceAccount configured"
    else
        log_fail "Federation ServiceAccount not found"
    fi
}

# Test networking
test_networking() {
    echo -e "${BLUE}=== Network Policy Tests ===${NC}"
    
    # Check if NetworkPolicy resources exist
    if kubectl get networkpolicies -A 2>/dev/null | grep -q "Allow\|viralvine"; then
        NETPOL_COUNT=$(kubectl get networkpolicies -A --no-headers 2>/dev/null | wc -l)
        log_pass "Network policies deployed: $NETPOL_COUNT"
    else
        log_skip "No network policies found"
    fi
}

# Test metrics collection
test_metrics() {
    echo -e "${BLUE}=== Metrics Collection Tests ===${NC}"
    
    # Test 1: ServiceMonitor for operator
    if kubectl get servicemonitor viralvine-operator -n viralvine-system &>/dev/null 2>/dev/null; then
        log_pass "Operator ServiceMonitor configured"
    else
        log_skip "Operator ServiceMonitor not configured"
    fi
    
    # Test 2: Check if metrics endpoint accessible
    METRICS_POD=$(kubectl get pod -n viralvine-system -l app=viralvine-operator -o jsonpath='{.items[0].metadata.name}' 2>/dev/null || echo "")
    if [ -n "$METRICS_POD" ]; then
        if kubectl exec -it "$METRICS_POD" -n viralvine-system -- curl -s http://localhost:8080/metrics &>/dev/null; then
            log_pass "Metrics endpoint responding"
        else
            log_skip "Metrics endpoint not accessible"
        fi
    fi
}

# Test RBAC
test_rbac() {
    echo -e "${BLUE}=== RBAC Tests ===${NC}"
    
    # Test 1: Operator ClusterRole
    if kubectl get clusterrole viralvine-operator &>/dev/null; then
        log_pass "Operator ClusterRole exists"
    else
        log_fail "Operator ClusterRole not found"
    fi
    
    # Test 2: Webhook ClusterRole
    if kubectl get clusterrole viralvine-webhook &>/dev/null; then
        log_pass "Webhook ClusterRole exists"
    else
        log_fail "Webhook ClusterRole not found"
    fi
}

# Test security contexts
test_security() {
    echo -e "${BLUE}=== Security Context Tests ===${NC}"
    
    # Check operator pod security context
    OPERATOR_POD=$(kubectl get pod -n viralvine-system -l app=viralvine-operator -o jsonpath='{.items[0].metadata.name}' 2>/dev/null || echo "")
    if [ -n "$OPERATOR_POD" ]; then
        RUN_AS_USER=$(kubectl get pod "$OPERATOR_POD" -n viralvine-system -o jsonpath='{.spec.securityContext.runAsUser}' 2>/dev/null || echo "")
        if [ "$RUN_AS_USER" = "1000" ]; then
            log_pass "Operator running as non-root (UID 1000)"
        else
            log_fail "Operator security context incorrect"
        fi
        
        RO_FS=$(kubectl get pod "$OPERATOR_POD" -n viralvine-system -o jsonpath='{.spec.containers[0].securityContext.readOnlyRootFilesystem}' 2>/dev/null || echo "false")
        if [ "$RO_FS" = "true" ]; then
            log_pass "Operator has read-only root filesystem"
        else
            log_fail "Operator root filesystem not read-only"
        fi
    fi
}

# Pod status check
test_pod_status() {
    echo -e "${BLUE}=== Pod Status Tests ===${NC}"
    
    log_info "Checking pod status across all namespaces..."
    
    FAILED_PODS=$(kubectl get pods -A --field-selector=status.phase!=Running,status.phase!=Succeeded 2>/dev/null | tail -n +2 | wc -l)
    if [ "$FAILED_PODS" -eq 0 ]; then
        log_pass "All pods running"
    else
        log_fail "$FAILED_PODS pods not running"
        kubectl get pods -A --field-selector=status.phase!=Running,status.phase!=Succeeded 2>/dev/null | tail -n +2
    fi
}

# Print summary
print_summary() {
    echo ""
    echo -e "${BLUE}╔════════════════════════════════════════════════════════════╗${NC}"
    echo -e "${BLUE}║                    Test Summary                            ║${NC}"
    echo -e "${BLUE}╚════════════════════════════════════════════════════════════╝${NC}"
    
    echo ""
    echo -e "${GREEN}Passed:${NC}  $TESTS_PASSED"
    echo -e "${YELLOW}Skipped:${NC} $TESTS_SKIPPED"
    echo -e "${RED}Failed:${NC}  $TESTS_FAILED"
    
    echo ""
    if [ $TESTS_FAILED -eq 0 ]; then
        echo -e "${GREEN}✓ All health checks passed!${NC}"
        echo ""
        echo "System is healthy and ready for production use."
        return 0
    else
        echo -e "${RED}✗ $TESTS_FAILED health check(s) failed${NC}"
        echo ""
        echo "Review failed checks above and run remediation steps."
        return 1
    fi
}

# Main execution
main() {
    print_header
    
    log_info "Running health checks for Phase 14.5.2..."
    log_info "Cluster: $(kubectl config current-context)"
    
    test_crds
    test_operator
    test_webhooks
    test_mutations
    test_kyverno
    test_image_scanning
    test_federation
    test_networking
    test_metrics
    test_rbac
    test_security
    test_pod_status
    
    print_summary
}

main "$@"
