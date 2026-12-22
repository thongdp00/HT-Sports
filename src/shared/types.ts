export type SportId =
  | 'all'
  | 'football'
  | 'tennis'
  | 'basketball'
  | 'volleyball'
  | 'billiards'
  | 'other';

export type StatusFilter = 'all' | 'live' | 'upcoming';

export type NetworkProfile = 'weak' | 'auto' | 'hd';

export interface StreamOption {
  id: string;
  label: string;
  url: string;
  format: 'hls' | 'flv' | 'other';
  headers: Record<string, string>;
  quality: 'HD' | 'SD' | 'AUTO';
  commentator?: string;
}

export interface MatchItem {
  id: string;
  source: string;
  sport: Exclude<SportId, 'all'>;
  isLive: boolean;
  timeText: string;
  dateText: string;
  displayTime: string;
  title: string;
  teamA: string;
  teamB: string;
  logoA?: string;
  logoB?: string;
  scoreA?: number;
  scoreB?: number;
  commentator?: string;
  streams: StreamOption[];
  sortKey: number;
}

export interface SourceGroup {
  name: string;
  liveCount: number;
  upcomingCount: number;
  matches: MatchItem[];
}

export interface MatchesResponse {
  updatedAt: string;
  isFallback: boolean;
  totalChannelsRaw: number;
  excludedVuaSanCoCount: number;
  totalMatches: number;
  liveMatches: number;
  sources: SourceGroup[];
  matches: MatchItem[];
  sourceUrl: string;
}

export interface DeviceSession {
  id: string;
  name: string;
  platform: 'Android TV' | 'TV Box' | 'Điện thoại' | 'Trình duyệt';
  qualityProfile: NetworkProfile;
  lastActiveAt: string;
  isCurrent: boolean;
}

export interface AndroidFileEntry {
  path: string;
  size: number;
  language: string;
  category: 'kotlin' | 'layout' | 'config' | 'resource' | 'docs';
  content: string;
}

export interface AndroidProjectResponse {
  projectName: string;
  packageName: string;
  minSdk: number;
  targetSdk: number;
  files: AndroidFileEntry[];
}
