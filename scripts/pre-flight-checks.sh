#!/bin/bash

# Pre-flight checks for ViralVine Phase 14.5.2 Production Deployment
# Run this before deploying to production to ensure system readiness

set -euo pipefail

# Color codes for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Global state
CHECKS_PASSED=0
CHECKS_FAILED=0
WARNINGS=0

# Logging functions
log_info() {
    echo -e "${BLUE}[INFO]${NC} $1"
}

log_success() {
    echo -e "${GREEN}[✓]${NC} $1"
    ((CHECKS_PASSED++))
}

log_error() {
    echo -e "${RED}[✗]${NC} $1"
    ((CHECKS_FAILED++))
}

log_warn() {
    echo -e "${YELLOW}[!]${NC} $1"
    ((WARNINGS++))
}

# Header
print_header() {
    echo ""
    echo -e "${BLUE}========================================${NC}"
    echo -e "${BLUE}$1${NC}"
    echo -e "${BLUE}========================================${NC}"
}

# Check Kubernetes cluster connectivity
check_kubernetes() {
    print_header "Kubernetes Cluster Checks"
    
    # Check kubectl installed
    if command -v kubectl &> /dev/null; then
        log_success "kubectl installed"
    else
        log_error "kubectl not found - install kubectl CLI"
        return 1
    fi
    
    # Check cluster connectivity
    if kubectl cluster-info &> /dev/null; then
        log_success "Cluster connectivity confirmed"
    else
        log_error "Cannot connect to Kubernetes cluster - check kubeconfig"
        return 1
    fi
    
    # Check Kubernetes version
    K8S_VERSION=$(kubectl version --short 2>/dev/null | grep "Server" | grep -oP 'v\d+\.\d+')
    if [[ "$K8S_VERSION" =~ v1\.(2[7-9]|3[0-9]) ]]; then
        log_success "Kubernetes version compatible: $K8S_VERSION"
    else
        log_warn "Kubernetes version is $K8S_VERSION (recommend v1.27+)"
    fi
    
    # Check node count
    NODE_COUNT=$(kubectl get nodes -q 2>/dev/null | wc -l)
    if [ "$NODE_COUNT" -ge 3 ]; then
        log_success "Cluster has $NODE_COUNT nodes (recommended: 3+)"
    else
        log_warn "Cluster has only $NODE_COUNT nodes (recommend 3+ for HA)"
    fi
    
    # Check node resources
    log_info "Checking node resources..."
    TOTAL_CPU=$(kubectl get nodes -o jsonpath='{.items[*].status.allocatable.cpu}' | \
        grep -oP '\d+' | awk '{sum+=$1} END {print sum}')
    TOTAL_MEM=$(kubectl get nodes -o jsonpath='{.items[*].status.allocatable.memory}' | \
        grep -oP '\d+' | awk '{sum+=$1} END {print sum}')
    
    if [ "$TOTAL_CPU" -ge 16 ]; then
        log_success "Total available CPU: ${TOTAL_CPU} cores (need 16+)"
    else
        log_error "Total available CPU: ${TOTAL_CPU} cores (need 16+)"
    fi
    
    if [ "$TOTAL_MEM" -ge 81920 ]; then
        log_success "Total available memory: $((TOTAL_MEM / 1024))Gi (need 80Gi+)"
    else
        log_error "Total available memory: $((TOTAL_MEM / 1024))Gi (need 80Gi+)"
    fi
}

# Check required permissions
check_rbac() {
    print_header "RBAC & Permissions Checks"
    
    # Check cluster-admin
    if kubectl auth can-i create clusterrolebindings --as=system:serviceaccount:default:default &>/dev/null; then
        log_success "User has cluster-admin permissions"
    else
        log_warn "User may not have cluster-admin - some operations may fail"
    fi
    
    # Check CRD permissions
    if kubectl auth can-i create customresourcedefinitions &>/dev/null; then
        log_success "User can create CustomResourceDefinitions"
    else
        log_error "User cannot create CRDs - required for Phase 14.5.2"
    fi
}

# Check namespace setup
check_namespaces() {
    print_header "Namespace Setup Checks"
    
    local namespaces=("viralvine-system" "viralvine-prod" "viralvine-staging" "kyverno" "cert-manager" "monitoring")
    
    if kubectl get namespace viralvine-system &>/dev/null; then
        log_success "viralvine-system namespace exists"
    else
        log_warn "viralvine-system namespace not found - will be created during deployment"
    fi
    
    if kubectl get namespace kyverno &>/dev/null; then
        log_success "kyverno namespace exists"
    else
        log_warn "kyverno namespace not found - create with: kubectl create namespace kyverno"
    fi
}

# Check cert-manager
check_cert_manager() {
    print_header "Cert-Manager Checks (Required for Webhooks)"
    
    if kubectl get namespace cert-manager &>/dev/null; then
        log_success "cert-manager namespace exists"
        
        CERT_MANAGER_READY=$(kubectl get deployment -n cert-manager cert-manager -o jsonpath='{.status.conditions[?(@.type=="Available")].status}' 2>/dev/null || echo "False")
        if [ "$CERT_MANAGER_READY" = "True" ]; then
            log_success "cert-manager deployment is ready"
        else
            log_warn "cert-manager deployment not ready - will be deployed"
        fi
    else
        log_warn "cert-manager namespace not found"
        log_info "Installing cert-manager with: helm install cert-manager jetstack/cert-manager..."
    fi
}

# Check API server for webhook support
check_webhook_support() {
    print_header "Webhook Support Checks"
    
    # Check MutatingWebhookConfiguration support
    if kubectl api-resources | grep -q "mutatingwebhookconfigurations"; then
        log_success "MutatingWebhookConfiguration supported"
    else
        log_error "MutatingWebhookConfiguration not supported"
    fi
    
    # Check ValidatingWebhookConfiguration support
    if kubectl api-resources | grep -q "validatingwebhookconfigurations"; then
        log_success "ValidatingWebhookConfiguration supported"
    else
        log_error "ValidatingWebhookConfiguration not supported"
    fi
}

# Check storage
check_storage() {
    print_header "Storage Checks (for PostgreSQL & Redis)"
    
    # Check PersistentVolume provisioner
    SC_COUNT=$(kubectl get storageclass --no-headers 2>/dev/null | wc -l)
    if [ "$SC_COUNT" -gt 0 ]; then
        log_success "Found $SC_COUNT storage class(es)"
        kubectl get storageclass --no-headers 2>/dev/null | head -3 | while read line; do
            echo "  - $line"
        done
    else
        log_warn "No storage classes found - persistent volumes may not work"
    fi
    
    # Check default storage class
    DEFAULT_SC=$(kubectl get storageclass -o jsonpath='{.items[?(@.metadata.annotations.storageclass\.kubernetes\.io/is-default-class=="true")].metadata.name}' 2>/dev/null)
    if [ -n "$DEFAULT_SC" ]; then
        log_success "Default storage class: $DEFAULT_SC"
    else
        log_warn "No default storage class - set one with: kubectl patch storageclass <name> -p '{\"metadata\": {\"annotations\":{\"storageclass.kubernetes.io/is-default-class\":\"true\"}}}'"
    fi
}

# Check ingress controller
check_ingress() {
    print_header "Ingress Controller Checks"
    
    INGRESS_CONTROLLERS=(nginx traefik haproxy istio)
    FOUND=false
    
    for controller in "${INGRESS_CONTROLLERS[@]}"; do
        if kubectl get deployment -A 2>/dev/null | grep -qi "$controller"; then
            log_success "Found ingress controller: $controller"
            FOUND=true
            break
        fi
    done
    
    if [ "$FOUND" = false ]; then
        log_warn "No common ingress controller detected - install with: helm install ingress-nginx ingress-nginx/ingress-nginx"
    fi
}

# Check Kyverno
check_kyverno() {
    print_header "Kyverno Checks (Required for Image Scanning)"
    
    if kubectl get deployment -n kyverno kyverno &>/dev/null; then
        local KYVERNO_READY=$(kubectl get deployment -n kyverno kyverno -o jsonpath='{.status.conditions[?(@.type=="Available")].status}' 2>/dev/null || echo "False")
        if [ "$KYVERNO_READY" = "True" ]; then
            log_success "Kyverno is installed and ready"
        else
            log_warn "Kyverno is installed but not ready"
        fi
    else
        log_warn "Kyverno not installed - install with: helm install kyverno kyverno/kyverno -n kyverno --create-namespace"
    fi
}

# Check Prometheus (optional but recommended)
check_prometheus() {
    print_header "Monitoring Stack Checks (Optional)"
    
    if kubectl get deployment -n monitoring prometheus &>/dev/null; then
        log_success "Prometheus deployment found in monitoring namespace"
    else
        log_warn "Prometheus not found - install for metrics collection"
    fi
}

# Check image registry access
check_registry_access() {
    print_header "Container Registry Access Checks"
    
    local registries=("gcr.io" "docker.io" "quay.io")
    
    for registry in "${registries[@]}"; do
        if timeout 5 kubectl run -it --rm registry-check --image=$registry/curlimages/curl:latest --restart=Never -- /bin/sh -c "echo 'Registry accessible'" &>/dev/null; then
            log_success "Can access $registry"
        else
            log_warn "Cannot access $registry - may be blocked by firewall"
        fi
    done
}

# Check DNS resolution
check_dns() {
    print_header "DNS Resolution Checks"
    
    if kubectl run -it --rm dns-check --image=busybox:1.35 --restart=Never -- nslookup kubernetes.default >/dev/null 2>&1; then
        log_success "DNS resolution working"
    else
        log_warn "DNS resolution test failed"
    fi
}

# Check network policies
check_network_policies() {
    print_header "Network Policy Support Checks"
    
    if kubectl api-resources | grep -q "networkpolicies"; then
        log_success "NetworkPolicy API supported"
    else
        log_warn "NetworkPolicy API not supported - install CNI plugin with network policy support"
    fi
}

# Generate summary
print_summary() {
    print_header "Pre-Flight Check Summary"
    
    echo ""
    echo -e "${GREEN}✓ Checks Passed: $CHECKS_PASSED${NC}"
    echo -e "${YELLOW}! Warnings: $WARNINGS${NC}"
    echo -e "${RED}✗ Checks Failed: $CHECKS_FAILED${NC}"
    echo ""
    
    if [ $CHECKS_FAILED -eq 0 ]; then
        echo -e "${GREEN}========================================${NC}"
        echo -e "${GREEN}✓ System is ready for deployment!${NC}"
        echo -e "${GREEN}========================================${NC}"
        return 0
    else
        echo -e "${RED}========================================${NC}"
        echo -e "${RED}✗ Fix ${CHECKS_FAILED} failures before deploying${NC}"
        echo -e "${RED}========================================${NC}"
        return 1
    fi
}

# Main execution
main() {
    echo ""
    echo -e "${BLUE}╔════════════════════════════════════════════════════════════╗${NC}"
    echo -e "${BLUE}║  ViralVine Phase 14.5.2 - Production Deployment Pre-Checks  ║${NC}"
    echo -e "${BLUE}╚════════════════════════════════════════════════════════════╝${NC}"
    echo ""
    
    check_kubernetes
    check_rbac
    check_namespaces
    check_cert_manager
    check_webhook_support
    check_storage
    check_ingress
    check_kyverno
    check_prometheus
    check_registry_access
    check_dns
    check_network_policies
    
    print_summary
}

# Run all checks
main
