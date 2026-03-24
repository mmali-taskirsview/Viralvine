// Defense Infrastructure Depth Engine
// Specialized domain management for critical defense infrastructure
// Strategic, Tactical, Intelligence, Personnel, and Cybersecurity systems

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// Strategic Defense System Management
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StrategicDefenseSystem {
    pub id: String,
    pub name: String,
    pub base_type: StrategicType,
    pub personnel_count: u32,
    pub readiness_level: u32, // 1-5, 5 = highest
    pub command_authority: String,
    pub airlift_capability_tons: u32,
    pub strategic_asset_count: u32,
    pub maintenance_status: f32, // 0-100
    pub deployment_status: String,
    pub operational_readiness_rating: f32, // 0-100, NIST standard
    pub security_clearance_compliance: f32, // 0-100, DCSA standard
    pub infrastructure_condition: f32, // 0-100
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum StrategicType {
    GlobalTransportCommand,
    StrategicAirlift,
    NuclearTriad,
    CommandCenter,
    AircraftCarrier,
}

/// Tactical Operations System Management
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TacticalOperationsSystem {
    pub id: String,
    pub name: String,
    pub command: String,
    pub unit_type: UnitType,
    pub personnel_assigned: u32,
    pub personnel_deployed: u32,
    pub equipment_operational: f32, // 0-1
    pub training_readiness: f32, // 0-100
    pub mission_capable_rate: f32, // 0-100, target >95%
    pub equipment_condition_avg: f32, // 0-100
    pub soldier_morale_score: f32, // 0-100
    pub leadership_assessment: f32, // 0-100
    pub readiness_ranking: u32, // 1 = ready, 2 = Not ready, 3 = unclear
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum UnitType {
    Infantry,
    Armor,
    Artillery,
    AirDefense,
    Combat,
    Support,
}

/// Intelligence & Surveillance System Management
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IntelligenceSurveillanceSystem {
    pub id: String,
    pub name: String,
    pub classification_level: String,
    pub intelligence_type: IntelligenceType,
    pub coverage_area_sq_miles: u64,
    pub data_collection_rate_gb_per_day: u64,
    pub analysis_latency_hours: f32,
    pub threat_detection_accuracy: f32, // 0-100%
    pub analyst_personnel: u32,
    pub system_uptime: f32, // 0-100%
    pub processing_power_capability: String,
    pub integration_level: f32, // 0-100, fusion level
    pub classified_incident_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum IntelligenceType {
    SIGINT,      // Signals Intelligence
    HUMINT,      // Human Intelligence
    IMINT,       // Imagery Intelligence
    MASINT,      // Measurement & Signature Intelligence
    GEOINT,      // Geospatial Intelligence
}

/// Personnel & Training System Management
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PersonnelTrainingSystem {
    pub id: String,
    pub name: String,
    pub branch_of_service: String,
    pub total_personnel: u32,
    pub trained_personnel: f32, // 0-100%
    pub proficiency_level_avg: f32, // 0-100
    pub morale_index: f32, // 0-100, target >75
    pub retention_rate: f32, // 0-100%, target >85%
    pub leadership_rating: f32, // 0-100
    pub training_facilities_condition: f32, // 0-100
    pub specialized_certifications_count: u32,
    pub promotion_pipeline_healthy: bool,
    pub recruiting_goal_achievement: f32, // 0-100%
    pub diversity_index: f32, // 0-100, target increased
}

/// Cybersecurity & Critical Systems Management
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CybersecurityDefenseSystem {
    pub id: String,
    pub system_name: String,
    pub classification_level: String,
    pub network_protection_level: u32, // 1-5, NIST framework
    pub threat_detection_capability: f32, // 0-100%
    pub incident_response_time_minutes: f32,
    pub security_patches_current: bool,
    pub vulnerability_count: u32, // target 0
    pub critical_vulnerabilities: u32,
    pub penetration_test_results: String,
    pub access_control_compliance: f32, // 0-100%
    pub encryption_status: f32, // 0-100%
    pub employee_security_training: f32, // 0-100%
    pub scada_system_protection: f32, // 0-100%, critical
    pub insider_threat_detection: f32, // 0-100%
}

/// Integrated Defense Health Score
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DefenseSystemHealth {
    pub timestamp: DateTime<Utc>,
    pub strategic_readiness: f32,
    pub tactical_readiness: f32,
    pub intelligence_capability: f32,
    pub personnel_strength: f32,
    pub cybersecurity_posture: f32,
    pub overall_readiness: f32,
    pub critical_gaps: Vec<String>,
    pub command_recommendations: Vec<String>,
}

/// Defense Depth Engine
pub struct DefenseDepthEngine {
    strategic_systems: HashMap<String, StrategicDefenseSystem>,
    tactical_systems: HashMap<String, TacticalOperationsSystem>,
    intelligence_systems: HashMap<String, IntelligenceSurveillanceSystem>,
    personnel_systems: HashMap<String, PersonnelTrainingSystem>,
    cyber_systems: HashMap<String, CybersecurityDefenseSystem>,
}

impl DefenseDepthEngine {
    pub fn new() -> Self {
        Self {
            strategic_systems: HashMap::new(),
            tactical_systems: HashMap::new(),
            intelligence_systems: HashMap::new(),
            personnel_systems: HashMap::new(),
            cyber_systems: HashMap::new(),
        }
    }

    // STRATEGIC DEFENSE SYSTEMS
    pub async fn register_strategic_system(&mut self, system: StrategicDefenseSystem) {
        self.strategic_systems.insert(system.id.clone(), system);
    }

    pub async fn assess_operational_readiness(&self, system_id: &str) -> Option<(f32, String)> {
        self.strategic_systems.get(system_id).map(|sys| {
            let score = sys.operational_readiness_rating;
            let status = match score {
                x if x >= 95.0 => "fully ready".to_string(),
                x if x >= 80.0 => "substantially ready".to_string(),
                x if x >= 65.0 => "partially ready - gaps identified".to_string(),
                _ => "not ready - immediate action required".to_string(),
            };
            (score, status)
        })
    }

    pub async fn evaluate_security_posture(&self, system_id: &str) -> Option<String> {
        self.strategic_systems.get(system_id).map(|sys| {
            match sys.security_clearance_compliance {
                x if x >= 98.0 => "excellent security compliance".to_string(),
                x if x >= 95.0 => "strong security posture".to_string(),
                x if x >= 90.0 => "acceptable with monitoring required".to_string(),
                _ => "security deficiency - remediation urgent".to_string(),
            }
        })
    }

    pub async fn assess_infrastructure_condition(&self, system_id: &str) -> Option<String> {
        self.strategic_systems.get(system_id).map(|sys| {
            match sys.infrastructure_condition {
                x if x >= 85.0 => "excellent condition".to_string(),
                x if x >= 75.0 => "good condition - maintain current program".to_string(),
                x if x >= 65.0 => "fair - increased maintenance required".to_string(),
                _ => "poor - modernization program essential".to_string(),
            }
        })
    }

    pub async fn evaluate_airlift_capability(&self, system_id: &str) -> Option<(u32, String)> {
        self.strategic_systems.get(system_id).map(|sys| {
            let capacity = sys.airlift_capability_tons;
            let assessment = if capacity > 200_000 {
                "full global strategic airlift capability".to_string()
            } else if capacity > 100_000 {
                "substantial airlift capability with limitations".to_string()
            } else {
                "limited airlift - supplemental resources needed".to_string()
            };
            (capacity, assessment)
        })
    }

    // TACTICAL OPERATIONS SYSTEMS
    pub async fn register_tactical_system(&mut self, system: TacticalOperationsSystem) {
        self.tactical_systems.insert(system.id.clone(), system);
    }

    pub async fn assess_unit_readiness(&self, unit_id: &str) -> Option<String> {
        self.tactical_systems.get(unit_id).map(|unit| {
            match unit.readiness_ranking {
                1 => "ready for immediate deployment".to_string(),
                2 => "not ready - training/equipment gaps exist".to_string(),
                _ => "readiness status unclear - assessment required".to_string(),
            }
        })
    }

    pub async fn evaluate_mission_capability(&self, unit_id: &str) -> Option<f32> {
        self.tactical_systems.get(unit_id).map(|unit| unit.mission_capable_rate)
    }

    pub async fn assess_personnel_strength(&self, unit_id: &str) -> Option<(u32, f32)> {
        self.tactical_systems.get(unit_id).map(|unit| {
            (unit.personnel_assigned, (unit.personnel_deployed as f32 / unit.personnel_assigned as f32))
        })
    }

    pub async fn evaluate_soldier_morale(&self, unit_id: &str) -> Option<String> {
        self.tactical_systems.get(unit_id).map(|unit| {
            match unit.soldier_morale_score {
                x if x >= 85.0 => "high morale - excellent unit cohesion".to_string(),
                x if x >= 75.0 => "good morale".to_string(),
                x if x >= 65.0 => "declining morale - leadership intervention recommended".to_string(),
                _ => "low morale - urgent leadership focus required".to_string(),
            }
        })
    }

    // INTELLIGENCE & SURVEILLANCE SYSTEMS
    pub async fn register_intelligence_system(&mut self, system: IntelligenceSurveillanceSystem) {
        self.intelligence_systems.insert(system.id.clone(), system);
    }

    pub async fn assess_threat_detection(&self, system_id: &str) -> Option<f32> {
        self.intelligence_systems.get(system_id).map(|sys| sys.threat_detection_accuracy)
    }

    pub async fn evaluate_analysis_speed(&self, system_id: &str) -> Option<String> {
        self.intelligence_systems.get(system_id).map(|sys| {
            match sys.analysis_latency_hours {
                x if x <= 1.0 => "real-time analysis capability".to_string(),
                x if x <= 6.0 => "rapid analysis - same day turnaround".to_string(),
                x if x <= 24.0 => "timely analysis - within 24 hours".to_string(),
                _ => "analysis delays - bottleneck identified".to_string(),
            }
        })
    }

    pub async fn assess_system_availability(&self, system_id: &str) -> Option<String> {
        self.intelligence_systems.get(system_id).map(|sys| {
            match sys.system_uptime {
                x if x >= 99.9 => "exceptional availability (99.9%+)".to_string(),
                x if x >= 99.0 => "excellent availability (99%+)".to_string(),
                x if x >= 98.0 => "good availability (98%+)".to_string(),
                _ => "availability concerns - redundancy/maintenance review needed".to_string(),
            }
        })
    }

    pub async fn evaluate_integration_level(&self, system_id: &str) -> Option<String> {
        self.intelligence_systems.get(system_id).map(|sys| {
            match sys.integration_level {
                x if x >= 90.0 => "full integration with intelligence community".to_string(),
                x if x >= 75.0 => "substantial integration - some gaps remain".to_string(),
                x if x >= 60.0 => "limited integration - interoperability challenges".to_string(),
                _ => "poor integration - significant fusion gaps".to_string(),
            }
        })
    }

    // PERSONNEL & TRAINING SYSTEMS
    pub async fn register_personnel_system(&mut self, system: PersonnelTrainingSystem) {
        self.personnel_systems.insert(system.id.clone(), system);
    }

    pub async fn assess_training_completion(&self, org_id: &str) -> Option<f32> {
        self.personnel_systems.get(org_id).map(|sys| sys.trained_personnel)
    }

    pub async fn evaluate_morale(&self, org_id: &str) -> Option<String> {
        self.personnel_systems.get(org_id).map(|sys| {
            match sys.morale_index {
                x if x >= 85.0 => "high morale - excellent unit cohesion".to_string(),
                x if x >= 75.0 => "good morale".to_string(),
                x if x >= 65.0 => "declining morale - retention risk".to_string(),
                _ => "low morale - critical personnel issues".to_string(),
            }
        })
    }

    pub async fn assess_retention_health(&self, org_id: &str) -> Option<String> {
        self.personnel_systems.get(org_id).map(|sys| {
            match sys.retention_rate {
                x if x >= 90.0 => "excellent retention".to_string(),
                x if x >= 85.0 => "healthy retention - meeting targets".to_string(),
                x if x >= 75.0 => "concerning retention losses - intervention needed".to_string(),
                _ => "retention crisis - critical readiness impact".to_string(),
            }
        })
    }

    pub async fn evaluate_recruiting(&self, org_id: &str) -> Option<String> {
        self.personnel_systems.get(org_id).map(|sys| {
            match sys.recruiting_goal_achievement {
                x if x >= 95.0 => "exceeding recruitment goals".to_string(),
                x if x >= 90.0 => "meeting recruitment targets".to_string(),
                x if x >= 80.0 => "slightly below targets - corrective action planned".to_string(),
                _ => "recruitment shortfall - significant gaps".to_string(),
            }
        })
    }

    // CYBERSECURITY & CRITICAL SYSTEMS
    pub async fn register_cyber_system(&mut self, system: CybersecurityDefenseSystem) {
        self.cyber_systems.insert(system.id.clone(), system);
    }

    pub async fn assess_cyber_posture(&self, system_id: &str) -> Option<(u32, String)> {
        self.cyber_systems.get(system_id).map(|sys| {
            let level = sys.network_protection_level;
            let status = match level {
                5 => "maximum protection - rostered maturity".to_string(),
                4 => "strong protection - aligned with NIST standards".to_string(),
                3 => "baseline protection - gaps in implementation".to_string(),
                2 => "weak protection - significant vulnerabilities".to_string(),
                _ => "inadequate protection - urgent remediation needed".to_string(),
            };
            (level, status)
        })
    }

    pub async fn evaluate_vulnerability_status(&self, system_id: &str) -> Option<(u32, String)> {
        self.cyber_systems.get(system_id).map(|sys| {
            let critical = sys.critical_vulnerabilities;
            let status = if critical > 0 {
                "CRITICAL VULNERABILITIES PRESENT - Immediate remediation required".to_string()
            } else if sys.vulnerability_count > 50 {
                "High vulnerability count - systematic patching program needed".to_string()
            } else if sys.vulnerability_count > 10 {
                "Moderate vulnerability count - continue patching program".to_string()
            } else {
                "vulnerability management effective".to_string()
            };
            (critical, status)
        })
    }

    pub async fn assess_threat_detection_capability(&self, system_id: &str) -> Option<String> {
        self.cyber_systems.get(system_id).map(|sys| {
            match sys.threat_detection_capability {
                x if x >= 99.0 => "exceptional threat detection (99%+)".to_string(),
                x if x >= 95.0 => "excellent detection capability (95%+)".to_string(),
                x if x >= 85.0 => "good detection (85%+) - some advanced threats may evade".to_string(),
                _ => "inadequate detection - advanced threat exposure".to_string(),
            }
        })
    }

    pub async fn evaluate_scada_protection(&self, system_id: &str) -> Option<String> {
        self.cyber_systems.get(system_id).map(|sys| {
            match sys.scada_system_protection {
                x if x >= 95.0 => "SCADA systems well protected".to_string(),
                x if x >= 85.0 => "SCADA protection adequate with monitoring".to_string(),
                x if x >= 70.0 => "SCADA systems vulnerable - hardening plan urgent".to_string(),
                _ => "CRITICAL: SCADA systems at risk - emergency action required".to_string(),
            }
        })
    }

    pub async fn assess_insider_threat_program(&self, system_id: &str) -> Option<String> {
        self.cyber_systems.get(system_id).map(|sys| {
            match sys.insider_threat_detection {
                x if x >= 90.0 => "excellent insider threat detection".to_string(),
                x if x >= 75.0 => "adequate insider threat program".to_string(),
                x if x >= 60.0 => "insider threat monitoring exists but gaps remain".to_string(),
                _ => "insider threat program inadequate - vulnerability exists".to_string(),
            }
        })
    }

    // INTEGRATED HEALTH ASSESSMENTS
    pub async fn get_defense_system_health(&self) -> DefenseSystemHealth {
        let strategic_score = self.strategic_systems.values()
            .map(|s| s.operational_readiness_rating)
            .sum::<f32>().max(1.0) / self.strategic_systems.len().max(1) as f32;

        let tactical_score = self.tactical_systems.values()
            .map(|t| t.mission_capable_rate)
            .sum::<f32>().max(1.0) / self.tactical_systems.len().max(1) as f32;

        let intel_score = self.intelligence_systems.values()
            .map(|i| (i.threat_detection_accuracy + i.system_uptime) / 2.0)
            .sum::<f32>().max(1.0) / self.intelligence_systems.len().max(1) as f32;

        let personnel_score = self.personnel_systems.values()
            .map(|p| (p.morale_index + (p.retention_rate * 1.0)) / 2.0)
            .sum::<f32>().max(1.0) / self.personnel_systems.len().max(1) as f32;

        let cyber_score = self.cyber_systems.values()
            .map(|c| {
                let protection_factor = (c.network_protection_level as f32 / 5.0) * 100.0;
                (protection_factor + c.threat_detection_capability) / 2.0
            })
            .sum::<f32>().max(1.0) / self.cyber_systems.len().max(1) as f32;

        let overall = (strategic_score + tactical_score + intel_score + personnel_score + cyber_score) / 5.0;

        let mut critical_gaps = Vec::new();
        if strategic_score < 80.0 { critical_gaps.push("Strategic readiness below acceptable levels".to_string()); }
        if tactical_score < 85.0 { critical_gaps.push("Tactical units below mission capable targets".to_string()); }
        if intel_score < 80.0 { critical_gaps.push("Intelligence capability degraded".to_string()); }
        if personnel_score < 75.0 { critical_gaps.push("Personnel morale and retention at risk".to_string()); }
        if cyber_score < 85.0 { critical_gaps.push("Cybersecurity posture inadequate".to_string()); }

        DefenseSystemHealth {
            timestamp: Utc::now(),
            strategic_readiness: strategic_score,
            tactical_readiness: tactical_score,
            intelligence_capability: intel_score,
            personnel_strength: personnel_score,
            cybersecurity_posture: cyber_score,
            overall_readiness: overall,
            critical_gaps,
            command_recommendations: vec![
                "Maintain continuous modernization programs".to_string(),
                "Invest in personnel readiness and retention".to_string(),
                "Strengthen cybersecurity across all domains".to_string(),
                "Enhance intelligence fusion and integration".to_string(),
                "Conduct quarterly readiness assessments".to_string(),
            ],
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_defense_depth_engine() {
        let mut engine = DefenseDepthEngine::new();

        let strategic = StrategicDefenseSystem {
            id: "STRATCOM-001".to_string(),
            name: "U.S. Strategic Command".to_string(),
            base_type: StrategicType::CommandCenter,
            personnel_count: 5000,
            readiness_level: 5,
            command_authority: "DoD".to_string(),
            airlift_capability_tons: 250000,
            strategic_asset_count: 150,
            maintenance_status: 92.0,
            deployment_status: "Ready".to_string(),
            operational_readiness_rating: 96.5,
            security_clearance_compliance: 98.8,
            infrastructure_condition: 88.0,
        };

        engine.register_strategic_system(strategic).await;
        assert_eq!(engine.strategic_systems.len(), 1);

        let readiness = engine.assess_operational_readiness("STRATCOM-001").await;
        assert!(readiness.is_some());
    }
}
