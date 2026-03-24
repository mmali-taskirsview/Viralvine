import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  FlatList,
  ActivityIndicator,
  RefreshControl,
  Alert,
  TouchableOpacity,
  useWindowDimensions,
} from 'react-native';
import { apiClient } from '../api';

interface Campaign {
  id: number;
  name: string;
  description: string;
  status: 'planned' | 'active' | 'completed';
  budget: number;
  start_date: string;
  end_date: string;
}

export default function CampaignsScreen({ navigation }: any) {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);

  const fetchCampaigns = async (pageNum = 1) => {
    try {
      const response = await apiClient.getCampaigns(pageNum, 10);
      if (pageNum === 1) {
        setCampaigns(response.campaigns);
      } else {
        setCampaigns((prev) => [...prev, ...response.campaigns]);
      }
      setHasMore(pageNum * 10 < response.total);
    } catch (error) {
      Alert.alert('Error', 'Failed to load campaigns');
      console.error('Campaigns fetch error:', error);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchCampaigns(1);
  }, []);

  const onRefresh = () => {
    setIsRefreshing(true);
    setPage(1);
    fetchCampaigns(1);
  };

  const onEndReached = () => {
    if (hasMore && !isRefreshing && !isLoading) {
      const nextPage = page + 1;
      setPage(nextPage);
      fetchCampaigns(nextPage);
    }
  };

  const handleCampaignPress = (campaign: Campaign) => {
    navigation.navigate('CampaignDetail', { campaign });
  };

  const renderCampaign = ({ item }: { item: Campaign }) => (
    <TouchableOpacity
      style={styles.campaignCard}
      onPress={() => handleCampaignPress(item)}
    >
      <View style={styles.campaignHeader}>
        <Text style={styles.campaignName}>{item.name}</Text>
        <View style={[styles.statusBadge, styles[`status${item.status}`]]}>
          <Text style={styles.statusText}>{item.status.charAt(0).toUpperCase() + item.status.slice(1)}</Text>
        </View>
      </View>

      {item.description && (
        <Text style={styles.campaignDescription} numberOfLines={2}>
          {item.description}
        </Text>
      )}

      <View style={styles.campaignDetails}>
        <View style={styles.detailItem}>
          <Text style={styles.detailLabel}>Budget</Text>
          <Text style={styles.detailValue}>${item.budget.toLocaleString()}</Text>
        </View>
        <View style={styles.detailItem}>
          <Text style={styles.detailLabel}>Duration</Text>
          <Text style={styles.detailValue}>
            {new Date(item.start_date).toLocaleDateString()} -{' '}
            {new Date(item.end_date).toLocaleDateString()}
          </Text>
        </View>
      </View>

      <Text style={styles.tapHint}>Tap for details →</Text>
    </TouchableOpacity>
  );

  if (isLoading && campaigns.length === 0) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color="#3b82f6" />
      </View>
    );
  }

  return (
    <FlatList
      data={campaigns}
      renderItem={renderCampaign}
      keyExtractor={(item) => item.id.toString()}
      style={styles.list}
      contentContainerStyle={styles.listContainer}
      refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} />}
      onEndReached={onEndReached}
      onEndReachedThreshold={0.5}
      ListEmptyComponent={
        !isLoading && campaigns.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>No campaigns found</Text>
            <Text style={styles.emptySubText}>Pull to refresh to load campaigns</Text>
          </View>
        ) : null
      }
      ListFooterComponent={
        isRefreshing && campaigns.length > 0 ? (
          <View style={styles.footerLoader}>
            <ActivityIndicator size="small" color="#3b82f6" />
          </View>
        ) : null
      }
    />
  );
}

const styles = StyleSheet.create({
  list: {
    flex: 1,
    backgroundColor: '#f9fafb',
  },
  listContainer: {
    padding: 16,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  campaignCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  campaignHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  campaignName: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1f2937',
    flex: 1,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    marginLeft: 8,
  },
  statusplanned: {
    backgroundColor: '#dbeafe',
  },
  statusactive: {
    backgroundColor: '#dcfce7',
  },
  statuscompleted: {
    backgroundColor: '#f3f4f6',
  },
  statusText: {
    fontSize: 12,
    fontWeight: '600',
  },
  campaignDescription: {
    fontSize: 14,
    color: '#6b7280',
    marginBottom: 12,
    lineHeight: 20,
  },
  campaignDetails: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#e5e7eb',
    paddingTop: 12,
    marginBottom: 12,
  },
  detailItem: {
    flex: 1,
  },
  detailLabel: {
    fontSize: 12,
    color: '#9ca3af',
    marginBottom: 4,
  },
  detailValue: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1f2937',
  },
  tapHint: {
    fontSize: 12,
    color: '#3b82f6',
    fontWeight: 'bold',
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: 48,
  },
  emptyText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#1f2937',
    marginBottom: 8,
  },
  emptySubText: {
    fontSize: 14,
    color: '#6b7280',
  },
  footerLoader: {
    paddingVertical: 16,
    alignItems: 'center',
  },
});
