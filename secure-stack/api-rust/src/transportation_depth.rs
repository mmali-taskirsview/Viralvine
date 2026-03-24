// Transportation Depth Engine
// Specialized domain management for critical transportation infrastructure
// Roads, Rail, Air, Maritime, and Public Transit systems

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

/// Road/Highway System Management
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RoadSystem {
    pub id: String,
    pub name: String,
    pub jurisdiction: String,
    pub road_type: RoadType,
    pub lane_miles: f64,
    pub pavement_condition_score: f32, // 0-100, target >70
    pub avg_daily_traffic: u32,
    pub capacity_utilization: f32, // 0-1
    pub crash_incidents_per_year: u32,
    pub construction_events: Vec<ConstructionEvent>,
    pub bridge_count: u32,
    pub bridge_condition_average: f32,
    pub pot_hole_reports: Vec<PotHoleReport>,
    pub safety_index: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum RoadType {
    Interstate,
    Highway,
    Arterial,
    Collector,
    Local,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConstructionEvent {
    pub id: String,
    pub location: String,
    pub event_type: String,
    pub duration: u32, // days
    pub lanes_affected: u32,
    pub start_date: DateTime<Utc>,
    pub estimated_completion: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PotHoleReport {
    pub id: String,
    pub severity: f32, // 0-1
    pub location: String,
    pub created_at: DateTime<Utc>,
    pub status: String,
}

/// Rail System Management
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RailSystem {
    pub id: String,
    pub name: String,
    pub system_type: RailType,
    pub rail_miles: f64,
    pub track_condition_score: f32, // 0-100, target >75
    pub passenger_annual: u64,
    pub freight_tonnage_annual: u64,
    pub safety_incidents_per_1m_miles: f32,
    pub aged_infrastructure_percent: f32,
    pub signaling_system: String,
    pub crossing_count: u32,
    pub crossing_safety_incidents: Vec<SafetyIncident>,
    pub maintenance_backlog_days: u32,
    pub on_time_performance: f32, // 0-1, target >95%
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum RailType {
    Freight,
    Passenger,
    Commuter,
    Metro,
    LightRail,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SafetyIncident {
    pub id: String,
    pub incident_type: String,
    pub severity: u32,
    pub location: String,
    pub timestamp: DateTime<Utc>,
}

/// Airport System Management
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AirportSystem {
    pub id: String,
    pub name: String,
    pub airport_type: AirportType,
    pub iata_code: String,
    pub annual_passengers: u64,
    pub runway_count: u32,
    pub runway_condition_score: f32, // target >80
    pub gate_capacity: u32,
    pub gate_utilization: f32,
    pub safety_record_years: u32,
    pub air_quality_index: f32,
    pub noise_complaints_annual: u32,
    pub equipment_age_average: f32, // years
    pub weather_delays_percent: f32,
    pub maintenance_incidents: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum AirportType {
    Major,
    Commercial,
    Regional,
    Private,
}

/// Port System Management
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PortSystem {
    pub id: String,
    pub name: String,
    pub port_type: PortType,
    pub teu_capacity_annual: u32, // Twenty-foot Equivalent Units
    pub teu_throughput_annual: u32,
    pub berth_count: u32,
    pub berth_utilization: f32,
    pub vessel_safety_incidents: Vec<String>,
    pub cargo_wait_time_avg_hours: f32,
    pub navigation_channel_condition: f32, // 0-100
    pub dredging_needs_cubic_yards: u64,
    pub environmental_compliance: f32, // 0-100, oil/spill prevention
    pub security_level: u32, // 1-5
    pub automation_percent: f32, // 0-1
    pub job_creation: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum PortType {
    Container,
    Breakbulk,
    RoRo, // Roll-on/Roll-off
    Bulk,
    NonContainer,
}

/// Public Transit System Management
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TransitSystem {
    pub id: String,
    pub name: String,
    pub transit_type: TransitType,
    pub total_routes: u32,
    pub annual_ridership: u64,
    pub on_time_performance: f32, // 0-1, target >95%
    pub fleet_size: u32,
    pub vehicle_age_average: f32, // years
    pub vehicle_condition_score: f32, // 0-100
    pub accessibility_compliance: f32, // 0-100, ADA target 100%
    pub safety_incidents_per_1m_riders: f32,
    pub customer_satisfaction: f32, // 0-100
    pub operational_cost_per_ride: f32,
    pub revenue_per_ride: f32,
    pub evening_weekend_service: bool,
    pub fare_assistance_eligible_percent: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum TransitType {
    Bus,
    Metro,
    Commuter,
    Streetcar,
    Ferry,
}

/// Integrated Health Score across all transportation domains
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TransportationSystemHealth {
    pub timestamp: DateTime<Utc>,
    pub road_score: f32,
    pub rail_score: f32,
    pub air_score: f32,
    pub maritime_score: f32,
    pub transit_score: f32,
    pub overall_score: f32,
    pub critical_alerts: Vec<String>,
    pub recommendations: Vec<String>,
}

/// Transportation Depth Engine
pub struct TransportationDepthEngine {
    roads: HashMap<String, RoadSystem>,
    rail_systems: HashMap<String, RailSystem>,
    airports: HashMap<String, AirportSystem>,
    ports: HashMap<String, PortSystem>,
    transit_systems: HashMap<String, TransitSystem>,
}

impl TransportationDepthEngine {
    pub fn new() -> Self {
        Self {
            roads: HashMap::new(),
            rail_systems: HashMap::new(),
            airports: HashMap::new(),
            ports: HashMap::new(),
            transit_systems: HashMap::new(),
        }
    }

    // ROAD SYSTEMS
    pub async fn register_road_system(&mut self, system: RoadSystem) {
        self.roads.insert(system.id.clone(), system);
    }

    pub async fn assess_pavement_condition(&self, road_id: &str) -> Option<(f32, String)> {
        self.roads.get(road_id).map(|road| {
            let score = road.pavement_condition_score;
            let severity = match score {
                x if x >= 70.0 => "excellent".to_string(),
                x if x >= 60.0 => "good".to_string(),
                x if x >= 50.0 => "fair".to_string(),
                x if x >= 40.0 => "poor".to_string(),
                _ => "critical".to_string(),
            };
            (score, severity)
        })
    }

    pub async fn calculate_congestion_risk(&self, road_id: &str) -> Option<String> {
        self.roads.get(road_id).map(|road| {
            match road.capacity_utilization {
                x if x >= 0.95 => "critical congestion".to_string(),
                x if x >= 0.85 => "heavy congestion".to_string(),
                x if x >= 0.75 => "moderate congestion".to_string(),
                _ => "acceptable flow".to_string(),
            }
        })
    }

    pub async fn assess_safety_risk(&self, road_id: &str) -> Option<f32> {
        self.roads.get(road_id).map(|road| {
            // Crashes per 100M vehicle-miles
            let crash_rate = (road.crash_incidents_per_year as f32 / road.avg_daily_traffic as f32) * 100.0;
            100.0 - (crash_rate.min(100.0))
        })
    }

    pub async fn evaluate_bridge_condition(&self, road_id: &str) -> Option<String> {
        self.roads.get(road_id).map(|road| {
            match road.bridge_condition_average {
                x if x >= 80.0 => "excellent".to_string(),
                x if x >= 70.0 => "good".to_string(),
                x if x >= 60.0 => "fair".to_string(),
                _ => "poor - rehabilitation needed".to_string(),
            }
        })
    }

    // RAIL SYSTEMS
    pub async fn register_rail_system(&mut self, system: RailSystem) {
        self.rail_systems.insert(system.id.clone(), system);
    }

    pub async fn assess_track_integrity(&self, rail_id: &str) -> Option<String> {
        self.rail_systems.get(rail_id).map(|rail| {
            match rail.track_condition_score {
                x if x >= 80.0 => "excellent condition".to_string(),
                x if x >= 70.0 => "good condition".to_string(),
                x if x >= 60.0 => "fair condition - maintenance scheduled".to_string(),
                _ => "poor condition - immediate rehabilitation required".to_string(),
            }
        })
    }

    pub async fn evaluate_safety_record(&self, rail_id: &str) -> Option<f32> {
        self.rail_systems.get(rail_id).map(|rail| {
            // Safety score: lower incident rate = higher score
            100.0 - (rail.safety_incidents_per_1m_miles.min(100.0))
        })
    }

    pub async fn assess_infrastructure_age(&self, rail_id: &str) -> Option<String> {
        self.rail_systems.get(rail_id).map(|rail| {
            match rail.aged_infrastructure_percent {
                x if x <= 20.0 => "modern infrastructure".to_string(),
                x if x <= 40.0 => "aging infrastructure - plan replacements".to_string(),
                x if x <= 60.0 => "significantly aged - replacements critical".to_string(),
                _ => "severely aged - replacement urgency high".to_string(),
            }
        })
    }

    pub async fn evaluate_on_time_performance(&self, rail_id: &str) -> Option<f32> {
        self.rail_systems.get(rail_id).map(|rail| rail.on_time_performance)
    }

    // AIRPORT SYSTEMS
    pub async fn register_airport(&mut self, airport: AirportSystem) {
        self.airports.insert(airport.id.clone(), airport);
    }

    pub async fn assess_runway_condition(&self, airport_id: &str) -> Option<String> {
        self.airports.get(airport_id).map(|airport| {
            match airport.runway_condition_score {
                x if x >= 85.0 => "excellent - safe operations".to_string(),
                x if x >= 75.0 => "good - routine maintenance".to_string(),
                x if x >= 65.0 => "fair - increased inspections".to_string(),
                _ => "poor - operations may be restricted".to_string(),
            }
        })
    }

    pub async fn calculate_capacity_pressure(&self, airport_id: &str) -> Option<String> {
        self.airports.get(airport_id).map(|airport| {
            match airport.gate_utilization {
                x if x >= 0.95 => "critical bottleneck".to_string(),
                x if x >= 0.85 => "high pressure".to_string(),
                x if x >= 0.75 => "moderate pressure".to_string(),
                _ => "healthy capacity".to_string(),
            }
        })
    }

    pub async fn assess_equipment_replacement_needs(&self, airport_id: &str) -> Option<(u32, String)> {
        self.airports.get(airport_id).map(|airport| {
            let age = airport.equipment_age_average as u32;
            let urgency = match age {
                0..=10 => "low - routine maintenance".to_string(),
                11..=20 => "moderate - plan replacements in 3-5 years".to_string(),
                21..=30 => "high - begin replacement program".to_string(),
                _ => "critical - immediate replacement prioritized".to_string(),
            };
            (age, urgency)
        })
    }

    // PORT SYSTEMS
    pub async fn register_port(&mut self, port: PortSystem) {
        self.ports.insert(port.id.clone(), port);
    }

    pub async fn assess_berth_utilization(&self, port_id: &str) -> Option<String> {
        self.ports.get(port_id).map(|port| {
            match port.berth_utilization {
                x if x >= 0.95 => "fully utilized - plan expansion".to_string(),
                x if x >= 0.85 => "high utilization".to_string(),
                x if x >= 0.70 => "good utilization".to_string(),
                _ => "available capacity".to_string(),
            }
        })
    }

    pub async fn evaluate_cargo_efficiency(&self, port_id: &str) -> Option<f32> {
        self.ports.get(port_id).map(|port| {
            let target_wait_time = 12.0; // hours
            if port.cargo_wait_time_avg_hours > target_wait_time {
                (target_wait_time / port.cargo_wait_time_avg_hours) * 100.0
            } else {
                100.0
            }
        })
    }

    pub async fn assess_dredging_urgency(&self, port_id: &str) -> Option<String> {
        self.ports.get(port_id).map(|port| {
            match port.dredging_needs_cubic_yards {
                0 => "no immediate dredging needed".to_string(),
                x if x < 100_000 => "minor dredging - routine maintenance".to_string(),
                x if x < 500_000 => "moderate dredging - plan within 2 years".to_string(),
                _ => "major dredging project required - high priority".to_string(),
            }
        })
    }

    pub async fn evaluate_environmental_compliance(&self, port_id: &str) -> Option<String> {
        self.ports.get(port_id).map(|port| {
            match port.environmental_compliance {
                x if x >= 90.0 => "excellent compliance".to_string(),
                x if x >= 75.0 => "good compliance".to_string(),
                x if x >= 60.0 => "fair - remediation plan needed".to_string(),
                _ => "poor - immediate action required".to_string(),
            }
        })
    }

    // PUBLIC TRANSIT SYSTEMS
    pub async fn register_transit_system(&mut self, system: TransitSystem) {
        self.transit_systems.insert(system.id.clone(), system);
    }

    pub async fn evaluate_accessibility(&self, transit_id: &str) -> Option<String> {
        self.transit_systems.get(transit_id).map(|transit| {
            match transit.accessibility_compliance {
                x if x >= 100.0 => "full ADA compliance".to_string(),
                x if x >= 95.0 => "substantial compliance - minor remediations".to_string(),
                x if x >= 85.0 => "significant compliance gaps - remediation plan critical".to_string(),
                _ => "major accessibility barriers - urgent intervention needed".to_string(),
            }
        })
    }

    pub async fn assess_fleet_condition(&self, transit_id: &str) -> Option<String> {
        self.transit_systems.get(transit_id).map(|transit| {
            if transit.vehicle_age_average > 15.0 {
                "aging fleet - replacement program urgent".to_string()
            } else if transit.vehicle_age_average > 10.0 {
                "aging fleet - plan replacements in 3-5 years".to_string()
            } else if transit.vehicle_age_average > 5.0 {
                "aging fleet - begin replacement planning".to_string()
            } else {
                "modern fleet".to_string()
            }
        })
    }

    pub async fn evaluate_service_equity(&self, transit_id: &str) -> Option<(f32, u32)> {
        self.transit_systems.get(transit_id).map(|transit| {
            (transit.fare_assistance_eligible_percent, transit.annual_ridership as u32)
        })
    }

    pub async fn assess_financial_health(&self, transit_id: &str) -> Option<String> {
        self.transit_systems.get(transit_id).map(|transit| {
            let revenue_ratio = transit.revenue_per_ride / transit.operational_cost_per_ride;
            match revenue_ratio {
                x if x >= 0.80 => "financially healthy - sustainable operations".to_string(),
                x if x >= 0.60 => "subsidy needed - 20-40% shortfall".to_string(),
                x if x >= 0.40 => "significant subsidy required - 60%+ shortfall".to_string(),
                _ => "severe financial crisis - major subsidy required".to_string(),
            }
        })
    }

    // INTEGRATED HEALTH ASSESSMENTS
    pub async fn get_transportation_system_health(&self) -> TransportationSystemHealth {
        let road_score = self.roads.values()
            .map(|r| r.pavement_condition_score)
            .sum::<f32>().max(1.0) / self.roads.len().max(1) as f32;

        let rail_score = self.rail_systems.values()
            .map(|r| r.track_condition_score)
            .sum::<f32>().max(1.0) / self.rail_systems.len().max(1) as f32;

        let air_score = self.airports.values()
            .map(|a| a.runway_condition_score)
            .sum::<f32>().max(1.0) / self.airports.len().max(1) as f32;

        let maritime_score = self.ports.values()
            .map(|p| p.navigation_channel_condition)
            .sum::<f32>().max(1.0) / self.ports.len().max(1) as f32;

        let transit_score = self.transit_systems.values()
            .map(|t| t.vehicle_condition_score)
            .sum::<f32>().max(1.0) / self.transit_systems.len().max(1) as f32;

        let overall = (road_score + rail_score + air_score + maritime_score + transit_score) / 5.0;

        let mut critical_alerts = Vec::new();
        if road_score < 60.0 { critical_alerts.push("Road pavement conditions critical".to_string()); }
        if rail_score < 70.0 { critical_alerts.push("Rail track integrity compromised".to_string()); }
        if air_score < 75.0 { critical_alerts.push("Airport runway conditions degrading".to_string()); }
        if maritime_score < 70.0 { critical_alerts.push("Port navigation channel maintenance urgent".to_string()); }
        if transit_score < 65.0 { critical_alerts.push("Public transit fleet aging rapidly".to_string()); }

        TransportationSystemHealth {
            timestamp: Utc::now(),
            road_score,
            rail_score,
            air_score,
            maritime_score,
            transit_score,
            overall_score: overall,
            critical_alerts,
            recommendations: vec![
                "Implement condition-based maintenance scheduling".to_string(),
                "Establish predictive maintenance programs".to_string(),
                "Optimize capital improvement budgets".to_string(),
                "Modernize aging infrastructure incrementally".to_string(),
            ],
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_transportation_depth_engine() {
        let mut engine = TransportationDepthEngine::new();

        let road = RoadSystem {
            id: "I-95".to_string(),
            name: "Interstate 95".to_string(),
            jurisdiction: "FHWA".to_string(),
            road_type: RoadType::Interstate,
            lane_miles: 1500.0,
            pavement_condition_score: 75.0,
            avg_daily_traffic: 65000,
            capacity_utilization: 0.78,
            crash_incidents_per_year: 45,
            construction_events: vec![],
            bridge_count: 180,
            bridge_condition_average: 72.0,
            pot_hole_reports: vec![],
            safety_index: 85.0,
        };

        engine.register_road_system(road).await;
        assert_eq!(engine.roads.len(), 1);

        let condition = engine.assess_pavement_condition("I-95").await;
        assert!(condition.is_some());
        assert_eq!(condition.unwrap().1, "good");
    }
}
