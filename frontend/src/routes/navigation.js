import {
  Building2,
  LayoutDashboard,
  Package,
  Route,
  Truck,
} from 'lucide-react';

export const NAVIGATION_ITEMS = [
  {
    name: 'Dashboard',
    to: '/',
    icon: LayoutDashboard,
    description: 'Overview and system readiness',
  },
  {
    name: 'Donations',
    to: '/donations',
    icon: Package,
    description: 'Blankets and winter clothing offers',
  },
  {
    name: 'Shelter Requests',
    to: '/shelter-requests',
    icon: Building2,
    description: 'Registered shelter supply needs',
  },
  {
    name: 'Volunteer Pickups',
    to: '/volunteer-pickups',
    icon: Route,
    description: 'Claimed and available pickup runs',
  },
  {
    name: 'Deliveries',
    to: '/deliveries',
    icon: Truck,
    description: 'Collection-to-shelter handoff log',
  },
];
