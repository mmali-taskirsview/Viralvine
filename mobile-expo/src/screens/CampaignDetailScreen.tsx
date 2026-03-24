import React, { useEffect, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { apiClient, CampaignResponse } from '../api';

export default function CampaignDetailScreen({ route }: any) {
  const { campaign } = route.params;
  const [data, setData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const fetchCampaignDetails = async () => {
      try {
        const response = await apiClient.getCampaignById(campaign.id);
        setData(response.data);
      } catch (error) {
        Alert.alert('Error', 'Failed to load campaign details');
      } finally {
        setIsLoading(false);
      }
    };

    fetchCampaignDetails();
  }, [campaign.id]);

  if (isLoading) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#3b82f6" />
      </View>
    );
  }

  if (!data) {
    return (
      <View style={styles.centerContainer}>
        <Text style={styles.errorText}>Failed to load campaign</Text>
      </View>
    );
  }

  const perf = data.performance || {};

  return (
    <ScrollView style={styles.container}>
      {/* Campaign Info */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Campaign Information</Text>
        <InfoRow label="Name" value={data.name} />
        <InfoRow label="Status" value={data.status} />
        <InfoRow label="Description" value={data.description || 'N/A'} isLarge={true} />
      </View>

      {/* Budget & Dates */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Budget & Timeline</Text>
        <InfoRow label="Budget" value={`$${data.budget.toLocaleString()}`} />
        <InfoRow label="Start Date" value={new Date(data.start_date).toLocaleDateString()} />
        <InfoRow label="End Date" value={new Date(data.end_date).toLocaleDateString()} />
      </View>

      {/* Performance Metrics */}
      {perf && Object.keys(perf).length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Performance Metrics</Text>
          <View style={styles.metricsGrid}>
            <MetricBox label="Impressions" value={perf.impressions?.toLocaleString() || '0'} />
            <MetricBox label="Clicks" value={perf.clicks?.toLocaleString() || '0'} />
            <MetricBox label="CTR" value={perf.ctr ? `${perf.ctr}%` : 'N/A'} />
            <MetricBox label="eCPM" value={perf.ecpm ? `$${perf.ecpm}` : 'N/A'} />
            <MetricBox label="Revenue" value={perf.revenue ? `$${perf.revenue.toFixed(2)}` : '$0'} />
          </View>
        </View>
      )}

      {/* Placements */}
      {data.placements && data.placements.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Placements</Text>
          {data.placements.map((placement: string, idx: number) => (
            <Text key={idx} style={styles.placementItem}>
              • {placement}
            </Text>
          ))}
        </View>
      )}
    </ScrollView>
  );
}

function InfoRow({
  label,
  value,
  isLarge = false,
}: {
  label: string;
  value: string;
  isLarge?: boolean;
}) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={[styles.infoValue, isLarge && styles.infoValueLarge]}>
        {value}
      </Text>
    </View>
  );
}

function MetricBox({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metricBox}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f9fafb',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  section: {
    backgroundColor: '#ffffff',
    marginHorizontal: 16,
    marginVertical: 8,
    borderRadius: 12,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#1f2937',
    marginBottom: 12,
  },
  infoRow: {
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
    paddingVertical: 12,
  },
  infoLabel: {
    fontSize: 12,
    color: '#6b7280',
    fontWeight: '500',
    marginBottom: 4,
  },
  infoValue: {
    fontSize: 14,
    color: '#1f2937',
    fontWeight: '600',
  },
  infoValueLarge: {
    fontSize: 14,
    lineHeight: 20,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  metricBox: {
    width: '48%',
    backgroundColor: '#f9fafb',
    borderRadius: 8,
    padding: 12,
    marginBottom: 10,
    alignItems: 'center',
  },
  metricLabel: {
    fontSize: 12,
    color: '#6b7280',
    marginBottom: 4,
  },
  metricValue: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#1f2937',
  },
  placementItem: {
    fontSize: 14,
    color: '#1f2937',
    marginBottom: 8,
    lineHeight: 20,
  },
  errorText: {
    fontSize: 16,
    color: '#ef4444',
    fontWeight: '600',
  },
});
