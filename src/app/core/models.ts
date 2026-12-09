export type UserRole = 'superadmin' | 'noc_admin' | 'security' | 'client' | 'badgeowner';

export type BadgeType = 'permanent' | 'temporary';
export type BadgeStatus = 'active' | 'suspended' | 'revoked';
export type EffectiveBadgeStatus = 'active' | 'suspended' | 'revoked' | 'expired' | 'scheduled' | 'unknown';
export type SecurityLevel = 'standard' | 'high' | 'critical';
export type VisitorOrigin = 'employee' | 'partner_company' | 'external';

export interface User {
  id: number;
  email: string;
  role: UserRole;
  first_name: string;
  last_name: string;
  phone: string;
  emergency_contact: string;
  avatar_url?: string | null;
  company_id: number | null;
  company_name: string | null;
  is_active?: boolean | number;
  created_at?: string;
}

export interface Company {
  id: number;
  name: string;
  vat_number: string;
  contact_email: string;
  phone: string;
  created_at: string;
  clients_count?: number;
  badgeowners_count?: number;
  rooms_count?: number;
  datacenters_count?: number;
}

export interface ServerRoom {
  id: number;
  hall_id?: number;
  company_id?: number;
  room_code: string;
  name: string;
  security_level: SecurityLevel;
  hall_name?: string;
  floor?: string;
  datacenter_id?: number;
  datacenter_code?: string;
  datacenter_name?: string;
  city?: string;
  company_name?: string;
  authorized_badges_count?: number;
}

export interface Hall {
  id: number;
  datacenter_id: number;
  name: string;
  floor: string;
  server_rooms: ServerRoom[];
}

export interface Datacenter {
  id: number;
  code: string;
  name: string;
  city: string;
  address: string;
  halls: Hall[];
}

export interface BadgeInfo {
  id: number;
  badge_uid: string;
  badge_type: BadgeType;
  status: BadgeStatus;
  clearance_level?: SecurityLevel;
  visitor_origin?: VisitorOrigin;
  source_company_id?: number | null;
  source_company_name?: string | null;
  own_site_clearance?: SecurityLevel;
  effective_status: EffectiveBadgeStatus;
  valid_from: string;
  valid_until: string | null;
  notes: string;
}

export interface Badgeowner {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  phone: string;
  emergency_contact: string;
  avatar_url?: string | null;
  company_id: number;
  company_name: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  badge: BadgeInfo;
  rooms: ServerRoom[];
}

export interface ScanLog {
  id: number;
  badge_uid: string;
  badge_id: number | null;
  badgeowner_name?: string;
  room_code: string;
  room_name?: string;
  hall_name?: string;
  datacenter_code?: string;
  granted: boolean;
  reason: string;
  scanned_at: string;
}

export interface ScanVerifyResponse {
  granted: boolean;
  action?: 'entry' | 'exit' | null;
  duration_seconds?: number | null;
  reason: string;
  scanned_at: string;
  badge: {
    badge_uid: string;
    badge_type: BadgeType;
    status: BadgeStatus;
    effective_status: EffectiveBadgeStatus;
    owner_name: string;
    company_name: string;
  } | null;
  room: {
    id: number;
    room_code: string;
    name: string;
    hall_name: string;
    datacenter_code: string;
    datacenter_name: string;
    company_name: string;
  };
}

export interface AuthorizedRoomWhitelist {
  room: {
    room_code: string;
    name: string;
    datacenter_code: string;
    hall_name: string;
    company_name: string;
  };
  generated_at: string;
  authorized_count: number;
  authorized_badges: Array<{
    badge_uid: string;
    badge_type: BadgeType;
    owner_name: string;
    valid_until: string | null;
  }>;
}

export interface RoomSession {
  id: number;
  badge_uid: string;
  badge_type: BadgeType;
  user_id: number;
  badgeowner_name: string;
  badgeowner_email?: string;
  badgeowner_phone?: string;
  badgeowner_emergency_contact?: string;
  avatar_url?: string | null;
  company_name: string;
  server_room_id: number;
  room_code: string;
  room_name: string;
  hall_name: string;
  datacenter_code: string;
  datacenter_name: string;
  entered_at: string;
  exited_at: string | null;
  duration_seconds: number;
  is_active: boolean;
  work_log: string;
  work_log_updated_at?: string | null;
}

export interface RoomSessionsResponse {
  active_count: number;
  completed_count: number;
  sessions: RoomSession[];
}

export interface DatacenterActivity {
  code: string;
  name: string;
  city: string;
  rooms_count: number;
  scans_count: number;
  granted_count: number;
}

export interface DashboardResponse {
  role: UserRole;
  stats: Record<string, number | string | null>;
  recent_scans: ScanLog[];
  datacenter_activity?: DatacenterActivity[];
  scan_summary?: {
    granted_count: number;
    denied_count: number;
  };
  simulation_running?: boolean;
}

export interface ProfileResponse {
  user: User;
  badge?: BadgeInfo | null;
  rooms?: ServerRoom[];
}

export interface RealtimeMessage {
  type: string;
  payload: Record<string, unknown>;
  timestamp: string;
}

export const ROLE_LABELS: Record<UserRole, string> = {
  superadmin: 'Superadmin',
  noc_admin: 'NOC Admin',
  security: 'Security',
  client: 'Client',
  badgeowner: 'Badgeowner',
};
