# Phase 14: In-App Purchases & Subscriptions (RevenueCat)

## Overview

Cross-platform in-app purchases using RevenueCat wrapper (simplifies StoreKit 2 for iOS and Google Play Billing for Android) with subscription management, revenue tracking, and entitlements.

---

## Part 1: RevenueCat Setup

### Installation

```bash
npm install react-native-purchases expo-build-properties

# Add to app.json
{
  "plugins": [
    "react-native-purchases/expo",
    [
      "expo-build-properties",
      {
        "android": {
          "compileSdkVersion": 34,
          "targetSdkVersion": 34,
          "minSdkVersion": 21
        },
        "ios": {
          "useFrameworks": "static"
        }
      }
    ]
  ]
}
```

### Configure RevenueCat in Backend

```typescript
// backend/purchases/config.ts
import Purchases from 'react-native-purchases';

export async function setupRevenueCat() {
  // Set log level for debugging
  await Purchases.setLogLevels({
    verbose: true,
  });

  // Initialize with API key from RevenueCat Dashboard
  await Purchases.configure({
    apiKey: process.env.REVENUECAT_API_KEY,
    appUserID: null, // Use default (Anonymous)
  });
}

// Configure entitlements
export const ENTITLEMENTS = {
  premium: 'premium',
  creator: 'creator',
  business: 'business',
};

export const SUBSCRIPTION_PACKAGES = {
  monthly: {
    ios: 'premium_monthly',
    android: 'premium_monthly',
  },
  yearly: {
    ios: 'premium_yearly',
    android: 'premium_yearly',
  },
  creator_monthly: {
    ios: 'creator_monthly',
    android: 'creator_monthly',
  },
};
```

### RevenueCat Dashboard Configuration

```
1. Go to https://app.revenuecat.com/
2. Create new app
3. Create entitlements: "premium", "creator", "business"
4. Configure product IDs (must match App Store Connect & Google Play Console)

iOS (App Store Connect):
- premium_monthly ($4.99/month)
- premium_yearly ($49.99/year)
- creator_monthly ($9.99/month)

Android (Google Play Console):
- premium_monthly ($4.99/month)
- premium_yearly ($49.99/year)
- creator_monthly ($9.99/month)
```

---

## Part 2: Mobile Subscription Management

### Hook for Purchases

```typescript
// hooks/useSubscription.ts
import { useEffect, useState } from 'react';
import Purchases, {
  PurchasesPackage,
  PurchasesProduct,
  PurchasesEntitlementInfo,
  PurchasesPermissionStatus,
} from 'react-native-purchases';

export function useSubscription() {
  const [packages, setPackages] = useState<PurchasesPackage[]>([]);
  const [entitlements, setEntitlements] = useState<PurchasesEntitlementInfo[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isPurchasing, setIsPurchasing] = useState(false);

  useEffect(() => {
    loadSubscriptions();
  }, []);

  async function loadSubscriptions() {
    try {
      setIsLoading(true);

      // Get available packages
      const offerings = await Purchases.getOfferings();
      if (offerings.current?.availablePackages) {
        setPackages(offerings.current.availablePackages);
      }

      // Get user entitlements
      const customerInfo = await Purchases.getCustomerInfo();
      const activeEntitlements = Object.values(
        customerInfo.entitlements.active
      ) as PurchasesEntitlementInfo[];

      setEntitlements(activeEntitlements);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setIsLoading(false);
    }
  }

  async function purchasePackage(pkg: PurchasesPackage) {
    try {
      setIsPurchasing(true);

      const { customerInfo } = await Purchases.purchasePackage(pkg);

      // Update entitlements
      const activeEntitlements = Object.values(
        customerInfo.entitlements.active
      ) as PurchasesEntitlementInfo[];

      setEntitlements(activeEntitlements);

      // Send to backend for verification
      await verifyPurchaseWithBackend(customerInfo);

      return true;
    } catch (err) {
      if ((err as any).userCancelled) {
        console.log('Purchase cancelled by user');
      } else {
        setError((err as Error).message);
        console.error('Purchase failed:', err);
      }

      return false;
    } finally {
      setIsPurchasing(false);
    }
  }

  async function restorePurchases() {
    try {
      await Purchases.restorePurchases();
      await loadSubscriptions();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function hasEntitlement(entitlementID: string): boolean {
    return entitlements.some((e) => e.identifier === entitlementID);
  }

  return {
    packages,
    entitlements,
    isLoading,
    error,
    isPurchasing,
    purchasePackage,
    restorePurchases,
    hasEntitlement,
    reloadSubscriptions: loadSubscriptions,
  };
}

async function verifyPurchaseWithBackend(customerInfo: any) {
  const token = await AsyncStorage.getItem('auth_token');

  await fetch(
    `${process.env.EXPO_PUBLIC_API_URL}/purchases/verify`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        originalAppUserId: customerInfo.originalAppUserId,
        entitlements: customerInfo.entitlements.active,
      }),
    }
  );
}
```

---

## Part 3: Paywall UI

### Subscription Packages Display

```typescript
// components/Paywall.tsx
import React, { useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { useSubscription } from '@/hooks/useSubscription';
import { PurchasesPackage } from 'react-native-purchases';

export function Paywall() {
  const { packages, isPurchasing, purchasePackage } = useSubscription();
  const [selectedPackage, setSelectedPackage] = useState<PurchasesPackage | null>(
    null
  );

  async function handlePurchase(pkg: PurchasesPackage) {
    setSelectedPackage(pkg);
    const success = await purchasePackage(pkg);

    if (success) {
      // Navigate or dismiss paywall
      console.log('Purchase successful');
    }
  }

  const formatPrice = (pkg: PurchasesPackage) => {
    return pkg.product?.priceString || '$0.00';
  };

  const getGaDescription = (pkg: PurchasesPackage) => {
    const monthlyPrice =
      pkg.product?.subscriptionPeriod?.numberOfUnits === 12
        ? (pkg.product?.price ?? 0) / 12
        : pkg.product?.price;

    return pkg.product?.subscriptionPeriod?.numberOfUnits === 12
      ? `$${monthlyPrice?.toFixed(2)}/month`
      : pkg.product?.priceString;
  };

  return (
    <ScrollView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Choose Your Plan</Text>
        <Text style={styles.subtitle}>
          Unlock exclusive features and boost your content
        </Text>
      </View>

      <View style={styles.packagesList}>
        {packages.map((pkg) => (
          <TouchableOpacity
            key={pkg.identifier}
            style={[
              styles.packageCard,
              selectedPackage?.identifier === pkg.identifier &&
                styles.packageCardSelected,
            ]}
            onPress={() => handlePurchase(pkg)}
          >
            <View style={styles.packageHeader}>
              <Text style={styles.packageName}>{pkg.product?.title}</Text>
              <Text style={styles.packagePrice}>{formatPrice(pkg)}</Text>
              <Text style={styles.packagePeriod}>
                {pkg.product?.subscriptionPeriod?.numberOfUnits === 12
                  ? 'per year'
                  : 'per month'}
              </Text>
            </View>

            <View style={styles.packageFeatures}>
              {getFeatures(pkg.identifier).map((feature, index) => (
                <View key={index} style={styles.featureRow}>
                  <Text style={styles.checkmark}>✓</Text>
                  <Text style={styles.featureName}>{feature}</Text>
                </View>
              ))}
            </View>

            {isPurchasing && selectedPackage?.identifier === pkg.identifier ? (
              <ActivityIndicator size="small" color="#0066cc" />
            ) : (
              <TouchableOpacity
                style={styles.purchaseButton}
                onPress={() => handlePurchase(pkg)}
              >
                <Text style={styles.purchaseButtonText}>
                  Subscribe Now
                </Text>
              </TouchableOpacity>
            )}
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.footer}>
        <Text style={styles.footerText}>
          Free trial for 7 days with latest version
        </Text>
        <Text style={styles.footerSubtext}>Cancel anytime</Text>
      </View>
    </ScrollView>
  );
}

function getFeatures(packageId: string): string[] {
  const features: { [key: string]: string[] } = {
    premium_monthly: [
      'Advanced Analytics',
      'Custom Branding',
      '30-Day Post History',
      'Priority Support',
    ],
    premium_yearly: [
      'Advanced Analytics',
      'Custom Branding',
      'Unlimited Post History',
      'Priority Support',
      'Save 20% vs monthly',
    ],
    creator_monthly: [
      'Everything in Premium',
      'Creator Dashboard',
      'Revenue Insights',
      'Direct Support',
      'Brand Partnerships',
    ],
  };

  return features[packageId] || [];
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 32,
    paddingBottom: 24,
    backgroundColor: '#fff',
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    color: '#666',
  },
  packagesList: {
    paddingHorizontal: 16,
    paddingVertical: 20,
    gap: 16,
  },
  packageCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    borderWidth: 2,
    borderColor: '#eee',
  },
  packageCardSelected: {
    borderColor: '#0066cc',
    backgroundColor: '#f0f5ff',
  },
  packageHeader: {
    marginBottom: 16,
  },
  packageName: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  packagePrice: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#0066cc',
  },
  packagePeriod: {
    fontSize: 12,
    color: '#999',
  },
  packageFeatures: {
    marginBottom: 16,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  checkmark: {
    fontSize: 16,
    color: '#4CAF50',
    marginRight: 8,
    fontWeight: 'bold',
  },
  featureName: {
    fontSize: 14,
    flex: 1,
  },
  purchaseButton: {
    backgroundColor: '#0066cc',
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  purchaseButtonText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 16,
  },
  footer: {
    paddingHorizontal: 20,
    paddingVertical: 24,
    alignItems: 'center',
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#eee',
  },
  footerText: {
    fontSize: 12,
    color: '#666',
    marginBottom: 4,
  },
  footerSubtext: {
    fontSize: 12,
    color: '#999',
  },
});
```

---

## Part 4: Backend Purchase Verification

### Purchase Webhook Handler

```typescript
// backend/purchases/webhook.ts
import { Controller, Post, Body, Headers } from '@nestjs/common';
import crypto from 'crypto';

@Controller('webhooks')
export class PurchaseWebhookController {
  constructor(private purchaseService: PurchaseService) {}

  @Post('/revenuecat')
  async handleRevenueCatWebhook(
    @Body() event: any,
    @Headers('x-revenuecat-signature') signature: string
  ) {
    // Verify webhook signature
    const isValid = this.verifySignature(event, signature);
    if (!isValid) {
      return { error: 'Invalid signature' };
    }

    const { type, event: eventData } = event;

    switch (type) {
      case 'INITIAL_PURCHASE':
        await this.purchaseService.handleInitialPurchase(eventData);
        break;

      case 'RENEWAL':
        await this.purchaseService.handleRenewal(eventData);
        break;

      case 'CANCELLATION':
        await this.purchaseService.handleCancellation(eventData);
        break;

      case 'EXPIRATION':
        await this.purchaseService.handleExpiration(eventData);
        break;

      case 'SUBSCRIPTION_PAUSED':
        await this.purchaseService.handlePaused(eventData);
        break;
    }

    return { success: true };
  }

  private verifySignature(event: any, signature: string): boolean {
    const secret = process.env.REVENUECAT_WEBHOOK_SECRET!;
    const payload = JSON.stringify(event);

    const expectedSignature = crypto
      .createHmac('sha256', secret)
      .update(payload)
      .digest('hex');

    return crypto.timingSafeEqual(
      Buffer.from(signature),
      Buffer.from(expectedSignature)
    );
  }
}
```

### Purchase Service

```typescript
// backend/purchases/service.ts
@Injectable()
export class PurchaseService {
  constructor(
    @InjectRepository(Subscription)
    private subscriptionRepo: Repository<Subscription>,
    @InjectRepository(User)
    private userRepo: Repository<User>,
  ) {}

  async handleInitialPurchase(event: any) {
    const { app_user_id, product_id, original_purchase_date } = event;

    const user = await this.userRepo.findOne({ externalId: app_user_id });
    if (!user) return;

    // Create subscription record
    const subscription = await this.subscriptionRepo.save({
      userId: user.id,
      productId: product_id,
      status: 'active',
      startDate: new Date(original_purchase_date),
      expiryDate: this.calculateExpiryDate(product_id),
    });

    // Grant entitlements
    await this.grantEntitlements(user.id, product_id);

    // Track revenue
    await this.trackRevenue(user.id, product_id, event);
  }

  async handleRenewal(event: any) {
    const { app_user_id, product_id } = event;

    // Update subscription expiry
    await this.subscriptionRepo.update(
      { userId: { externalId: app_user_id }, productId: product_id },
      {
        expiryDate: this.calculateExpiryDate(product_id),
        lastRenewalDate: new Date(),
      }
    );

    await this.trackRevenue(app_user_id, product_id, event);
  }

  async handleCancellation(event: any) {
    const { app_user_id, product_id } = event;

    // Mark as cancelled but keep record
    await this.subscriptionRepo.update(
      { userId: { externalId: app_user_id } },
      {
        status: 'cancelled',
        cancelledAt: new Date(),
      }
    );

    // Revoke entitlements
    await this.revokeEntitlements(app_user_id, product_id);
  }

  async handleExpiration(event: any) {
    const { app_user_id } = event;

    // Mark as expired
    await this.subscriptionRepo.update(
      { userId: { externalId: app_user_id } },
      { status: 'expired' }
    );

    await this.revokeEntitlements(app_user_id);
  }

  private async grantEntitlements(userId: string, productId: string) {
    const entitlements = this.mapProductToEntitlements(productId);

    const user = await this.userRepo.findOne(userId);
    if (user) {
      user.entitlements = [...(user.entitlements || []), ...entitlements];
      await this.userRepo.save(user);
    }
  }

  private async revokeEntitlements(userId: string, productId?: string) {
    const user = await this.userRepo.findOne(userId);
    if (user) {
      if (productId) {
        const revokeEntitlements = this.mapProductToEntitlements(productId);
        user.entitlements = user.entitlements?.filter(
          (e) => !revokeEntitlements.includes(e)
        ) || [];
      } else {
        user.entitlements = [];
      }

      await this.userRepo.save(user);
    }
  }

  private mapProductToEntitlements(productId: string): string[] {
    const mapping: { [key: string]: string[] } = {
      premium_monthly: ['premium'],
      premium_yearly: ['premium'],
      creator_monthly: ['premium', 'creator'],
    };

    return mapping[productId] || [];
  }

  private calculateExpiryDate(productId: string): Date {
    const date = new Date();

    if (productId.includes('yearly')) {
      date.setFullYear(date.getFullYear() + 1);
    } else {
      date.setMonth(date.getMonth() + 1);
    }

    return date;
  }

  private async trackRevenue(userId: string, productId: string, event: any) {
    // Store in analytics for revenue tracking
    const price = event.price || 0;
    const currency = event.currency || 'USD';

    await this.analyticsDb.insert('revenue_events', {
      userId,
      productId,
      amount: price,
      currency,
      timestamp: new Date(),
    });
  }
}
```

---

## Part 5: Entitlement Checks & Feature Gates

### Feature Gating Hook

```typescript
// hooks/useFeatureGate.ts
export function useFeatureGate() {
  const { hasEntitlement, entitlements } = useSubscription();

  return {
    // Feature availability
    canAccessAdvancedAnalytics: () => hasEntitlement('premium'),
    canUseCustomBranding: () => hasEntitlement('premium'),
    canAccessCreatorTools: () => hasEntitlement('creator'),
    canAccessUnlimitedHistory: () => hasEntitlement('premium_yearly'),

    // Feature details
    analyticsRetentionDays: hasEntitlement('premium_yearly') ? null : 30,
    maxScheduledPosts: hasEntitlement('creator') ? null : 10,
    maxTeamMembers: hasEntitlement('business') ? null : 1,
  };
}
```

### Feature-Gated Component

```typescript
// components/FeatureGate.tsx
export function AdvancedAnalytics() {
  const { canAccessAdvancedAnalytics } = useFeatureGate();
  const router = useRouter();

  if (!canAccessAdvancedAnalytics()) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Advanced Analytics</Text>
        <Text style={styles.message}>
          Upgrade to Premium to access detailed analytics
        </Text>

        <TouchableOpacity
          style={styles.upgradeButton}
          onPress={() => router.push('/settings/upgrade')}
        >
          <Text style={styles.upgradeButtonText}>Upgrade Now</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return <AnalyticsDashboard />;
}
```

---

Related: [OFFLINE_FIRST_ARCHITECTURE.md](OFFLINE_FIRST_ARCHITECTURE.md), [NOTIFICATIONS_SYSTEM.md](NOTIFICATIONS_SYSTEM.md)
