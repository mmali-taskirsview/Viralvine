import React, { useEffect } from 'react';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator, NativeStackScreenProps } from '@react-navigation/native-stack';
import { createBottomTabNavigator, BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { AuthProvider, useAuth } from './AuthContext';

// Screens
import LoginScreen from './screens/LoginScreen';
import DashboardScreen from './screens/DashboardScreen';
import CampaignsScreen from './screens/CampaignsScreen';
import CampaignDetailScreen from './screens/CampaignDetailScreen';
import ProfileScreen from './screens/ProfileScreen';
import SplashLoadingScreen from './screens/SplashLoadingScreen';

type TabParamList = {
  Dashboard: undefined;
  Campaigns: undefined;
  Profile: undefined;
};

type StackParamList = {
  Login: undefined;
};

type CampaignStackParamList = {
  CampaignsList: undefined;
  CampaignDetail: { campaign?: { name: string } };
};

const Stack = createNativeStackNavigator<StackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();
const CampaignStack = createNativeStackNavigator<CampaignStackParamList>();

SplashScreen.preventAutoHideAsync();

function AuthNavigator() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        animationEnabled: true,
      }}
    >
      <Stack.Screen name="Login" component={LoginScreen} />
    </Stack.Navigator>
  );
}

function AppNavigator() {
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        tabBarIcon: ({ focused, color, size }: { focused: boolean; color: string; size: number }) => {
          let iconName: keyof typeof Ionicons.glyphMap = 'home';

          if (route.name === 'Dashboard') {
            iconName = focused ? 'stats-chart' : 'stats-chart-outline';
          } else if (route.name === 'Campaigns') {
            iconName = focused ? 'briefcase' : 'briefcase-outline';
          } else if (route.name === 'Profile') {
            iconName = focused ? 'person' : 'person-outline';
          }

          return <Ionicons name={iconName} size={size} color={color} />;
        },
        tabBarActiveTintColor: '#3b82f6',
        tabBarInactiveTintColor: '#9ca3af',
        headerShown: true,
        animationEnabled: true,
      })}
    >
      <Tab.Screen
        name="Dashboard"
        component={DashboardScreen}
        options={{
          title: 'Dashboard',
          headerStyle: {
            backgroundColor: '#ffffff',
          },
          headerTitleStyle: {
            color: '#1f2937',
            fontWeight: '700',
            fontSize: 18,
          },
        }}
      />
      <Tab.Screen
        name="Campaigns"
        component={CampaignsNavigator}
        options={{
          title: 'Campaigns',
          headerShown: false,
        }}
      />
      <Tab.Screen
        name="Profile"
        component={ProfileScreen}
        options={{
          title: 'Profile',
          headerStyle: {
            backgroundColor: '#ffffff',
          },
          headerTitleStyle: {
            color: '#1f2937',
            fontWeight: '700',
            fontSize: 18,
          },
        }}
      />
    </Tab.Navigator>
  );
}

function CampaignsNavigator() {
  return (
    <CampaignStack.Navigator
      screenOptions={{
        headerStyle: {
          backgroundColor: '#ffffff',
        },
        headerTitleStyle: {
          color: '#1f2937',
          fontWeight: '700',
          fontSize: 18,
        },
        headerTintColor: '#3b82f6',
      }}
    >
      <CampaignStack.Screen
        name="CampaignsList"
        component={CampaignsScreen}
        options={{
          title: 'Campaigns',
        }}
      />
      <CampaignStack.Screen
        name="CampaignDetail"
        component={CampaignDetailScreen}
        options={({ route }: NativeStackScreenProps<CampaignStackParamList, 'CampaignDetail'>) => ({
          title: route.params?.campaign?.name || 'Campaign',
        })}
      />
    </CampaignStack.Navigator>
  );
}

function RootNavigator() {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return <SplashLoadingScreen />;
  }

  return (
    <NavigationContainer>
      {isAuthenticated ? <AppNavigator /> : <AuthNavigator />}
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <RootNavigator />
    </AuthProvider>
  );
}
