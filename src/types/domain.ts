import type { RunWorkoutNode } from './running';

export type TrainingGroup = string;
export type PostseasonGroup = 'Varsity' | 'JV' | 'Alt';
export type AnyTrainingGroup = TrainingGroup | PostseasonGroup;

export type TeamLogoIconId = 'Award' | 'Flame' | 'Shield' | 'Trophy' | 'Zap' | 'Compass' | 'Star';
export type CoachingMode = 'high_school' | 'adult';
export type TeamLevel = 'high_school' | 'collegiate' | 'club';
export type VolumeUnit = 'min' | 'mi';

export type DisciplineId = 'sprints' | 'hurdles' | 'mid_distance' | 'distance';
export type MeetType = 'outdoor_track' | 'indoor_track' | 'xc';

export interface MeetEventDefaults {
  xc: string[];
  indoor_track: string[];
  outdoor_track: string[];
}
export type WorkoutInputTemplate =
  | 'duration'
  | 'wu_main_cd'
  | 'reps_sets'
  | 'freeform'
  | 'recovery'
  | 'race'
  | 'off';

export interface TenantWorkoutType {
  id: string;
  label: string;
  template: WorkoutInputTemplate;
  enabled: boolean;
  disciplines: DisciplineId[];
  defaultPaceZone?: PaceZone;
  defaultIntensityPct?: number | null;
  supportsAutoCutdown?: boolean;
  isCustom?: boolean;
}

export interface TrainingBand {
  id: string;
  name: string;
  color: string;
  easyCutdownMin?: number;
  longCutdownMin?: number;
  discipline?: DisciplineId;
  autoCascade?: boolean;
}

export interface TeamSettings {
  programId?: string;
  coachingMode: CoachingMode;
  teamLevel?: TeamLevel;
  teamName: string;
  teamShortName?: string;
  teamSubtitle: string;
  primaryColor: string;
  accentColor: string;
  logoType: 'icon' | 'image';
  logoIcon: TeamLogoIconId;
  logoDataUrl: string | null;
  trainingBands: TrainingBand[];
  defaultVolumeUnit?: VolumeUnit;
  enabledDisciplines?: DisciplineId[];
  enabledEvents?: string[];
  meetEventDefaults?: MeetEventDefaults;
  workoutTypes?: TenantWorkoutType[];
  customRoutines?: Routine[];
  hiddenRoutineIds?: string[];
  weatherLabel?: string;
  weatherLat?: number | null;
  weatherLon?: number | null;
  practiceLocations?: string[];
  practiceTimes?: string[];
  allowedJoinDomains?: string[];
  requireStudentEmailDomain?: boolean;
  showFoundryLink?: boolean;
  messagingEnabled?: boolean;
  isSuspended?: boolean;
  suspendedAt?: string | null;
  suspendedReason?: string;
  updatedAt?: string;
}

export interface AdminProgramSummary {
  programId: string;
  teamName: string;
  teamSubtitle?: string;
  coachingMode: CoachingMode;
  primaryColor?: string;
  accentColor?: string;
  weatherLabel?: string;
  isSuspended?: boolean;
  suspendedAt?: string | null;
  suspendedReason?: string;
  coachCount: number;
  athleteCount: number;
  userCount?: number;
  workoutCount: number;
  logCount?: number;
  inviteCount?: number;
  lastActivityAt?: string;
  updatedAt: string;
}

export interface AdminTenantAccount {
  userId: string;
  email: string;
  displayName: string;
  role: UserRole;
  athleteId: string | null;
  coachId: string | null;
  isSuspended: boolean;
  suspendedAt: string | null;
  suspendedReason: string;
  createdAt: string;
  updatedAt: string;
  lastSignInAt: string | null;
}

export interface AdminTenantDetail {
  program: {
    programId: string;
    teamName: string;
    teamSubtitle: string;
    coachingMode: CoachingMode;
    primaryColor: string;
    accentColor: string;
    weatherLabel: string;
    isSuspended: boolean;
    suspendedAt: string | null;
    suspendedReason: string;
    trainingBands: TrainingBand[];
    updatedAt: string;
  };
  stats: {
    coachCount: number;
    activeAthleteCount: number;
    inactiveAthleteCount: number;
    userCount: number;
    seasonCount: number;
    workoutCount: number;
    logCount: number;
    resultCount: number;
    eventCount: number;
    activeInviteCount: number;
  };
  accounts: AdminTenantAccount[];
  coaches: Array<{
    id: string;
    displayName: string;
    email: string;
    roleTitle: string;
    isActive: boolean;
  }>;
  seasons: Array<{
    id: string;
    name: string;
    sport: SeasonSport;
    startDate: string;
    endDate: string;
    isActive: boolean;
  }>;
  inviteCodes: Array<{
    code: string;
    targetRole: 'athlete' | 'parent' | 'coach' | 'program_owner';
    usesCount: number;
    maxUses: number | null;
    isActive: boolean;
    createdAt: string;
  }>;
  recentWorkouts: Array<{
    id: string;
    workoutDate: string;
    workoutCategory: string;
    phase: string;
    location: string;
    updatedAt: string;
  }>;
  recentLogs: Array<{
    id: string;
    logDate: string;
    completionStatus: string;
    injuryFlag: string;
    actualMiles: number | null;
    updatedAt: string;
  }>;
}

export type SeasonSport = 'XC' | 'Track';
export type SeasonPhase = 'Pre-Season' | 'In Season' | 'Competition' | 'Postseason';

export type BuiltInWorkoutCategory =
  | 'Easy / Base Run'
  | 'Long Run'
  | 'Tempo'
  | 'Progression'
  | 'PPM'
  | 'Fartlek'
  | 'Intervals'
  | 'Block Starts / Accel'
  | 'Max Velocity / Flys'
  | 'Speed Endurance'
  | 'Lactate Tolerance'
  | 'Extensive Tempo'
  | 'Hurdle Rhythm'
  | 'Plyos / Lift'
  | 'Premeet'
  | 'Race / Meet'
  | 'Recovery / XT'
  | 'Off';

export type WorkoutCategory = BuiltInWorkoutCategory | (string & {});

export type PaceZone =
  | 'Easy'
  | 'Tempo_Low'
  | 'Tempo_25'
  | 'Tempo_30'
  | 'Tempo_45'
  | 'Tempo_High'
  | '5K_Mile'
  | '5K_1K'
  | 'vVO2_Mile'
  | 'vVO2_1K'
  | '3200m'
  | '1600m'
  | '800m'
  | 'Half_Marathon'
  | 'Marathon';

export type CompletionStatus =
  | 'Completed'
  | 'OYO Completed'
  | 'Modified'
  | 'Cross-Train'
  | 'Rest/Injured'
  | 'Missed';

export type InjuryFlag = 'None' | 'Tightness' | 'Pain - Need Trainer';
export type VdotPreferenceMode = 'recent' | 'season_best' | 'custom';
export type UserRole = 'athlete' | 'parent' | 'coach' | 'admin';
export type ThemeMode = 'light' | 'dark';

export interface Season {
  id: string;
  programId?: string;
  name: string;
  sport: SeasonSport;
  startDate: string;
  endDate: string;
  stateMeetDate: string | null;
  boysStateMeetDate?: string | null;
  girlsStateMeetDate?: string | null;
  preseasonStart: string | null;
  callOutMeetingDate?: string | null;
  inSeasonStart: string | null;
  compStartDate: string | null;
  postseasonStart: string | null;
  finishDate: string | null;
  banquetDate?: string | null;
  isActive: boolean;
}

export interface Coach {
  id: string;
  programId?: string;
  firstName: string;
  lastName: string;
  displayName: string;
  email?: string;
  roleTitle: string;
  isActive: boolean;
  disciplines?: DisciplineId[];
  disciplineLocked?: boolean;
}

export interface AthletePaceOverrides {
  easyLowSec?: number;
  easyHighSec?: number;
  tempoLowSec?: number;
  tempo25Sec?: number;
  tempo30Sec?: number;
  tempo45Sec?: number;
  tempoHighSec?: number;
  pace5kMileSec?: number;
  vvo2MileSec?: number;
  pace3200mSec?: number;
  pace1600mSec?: number;
  pace800mSec?: number;
  halfMarathonMileSec?: number;
  marathonMileSec?: number;
  note?: string;
  updatedAt?: string;
}

export interface Athlete {
  id: string;
  programId?: string;
  firstName: string;
  lastName: string;
  displayName: string;
  aliases: string[];
  gradYear: number | null;
  gender: 'F' | 'M' | 'X';
  trainingGroup: TrainingGroup;
  postseasonGroup: PostseasonGroup | null;
  manualVdot: number | null;
  customPaceOverrides?: AthletePaceOverrides | null;
  isActive: boolean;
  email?: string;
  disciplines?: DisciplineId[];
}

export interface WeatherLocationPreference {
  label: string;
  lat: number;
  lon: number;
}

export interface UserProfile {
  userId: string;
  email: string;
  role: UserRole;
  programId?: string | null;
  athleteId: string | null;
  coachId: string | null;
  displayName: string;
  theme: ThemeMode;
  preferredVdotMode: VdotPreferenceMode;
  customVdot: number | null;
  weatherOverride?: WeatherLocationPreference | null;
  isSuspended?: boolean;
  suspendedAt?: string | null;
  suspendedReason?: string;
}

export interface VdotEntry {
  vdot: number;
  easyLowSec: number;
  easyHighSec: number;
  tempoLowSec: number;
  tempo25Sec: number;
  tempo30Sec: number;
  tempo45Sec: number;
  tempoHighSec: number;
  pace5kMileSec: number;
  pace5k1kSec: number;
  vvo2MileSec: number;
  vvo21kSec: number;
  pace3200mSec: number;
  pace1600mSec: number;
  pace800mSec: number;
  race5kSec: number;
  race3200mSec: number;
  race1600mSec: number;
  race800mSec: number;
  paceHalfMileSecOverride?: number;
  paceMarathonMileSecOverride?: number;
  overriddenZones?: PaceZone[];
}

export interface RoutineExercise {
  id: string;
  order: number;
  name: string;
  reps: string;
  prescription: string;
}

export type RoutineDefaultSlot = 'before' | 'after';

export interface PracticeFlowBlock {
  kind: 'routine' | 'workout' | 'strides';
  routineName?: string;
}

export interface Routine {
  id: string;
  name: string;
  category: string;
  description: string;
  exercises: RoutineExercise[];
  sortOrder: number;
  disciplines?: DisciplineId[];
  defaultSlot?: RoutineDefaultSlot;
  isCustom?: boolean;
}

export type DurationUnit = 'min' | 'sec';
export type DistanceUnit = 'm' | 'mi';
export type RecoveryUnit = 'min' | 'sec' | 'm';

export interface StructuredCellFields {
  minutes?: number | null;
  miles?: number | null;
  warmupMin?: number | null;
  cooldownMin?: number | null;
  mainValue?: number | null;
  mainUnit?: 'min' | 'mi';
  mainWorkout?: string;
  sets?: number | null;
  reps?: number | null;
  workAmount?: number | null;
  workUnit?: DurationUnit | DistanceUnit;
  recoveryAmount?: number | null;
  recoveryUnit?: RecoveryUnit;
  setRestAmount?: number | null;
  setRestUnit?: DurationUnit;
  intensityPct?: number | null;
  hurdleCount?: number | null;
  hurdleHeight?: string;
  hurdleSpacing?: string;
  hurdleRhythm?: string;
  // Legacy optional string fields
  workTime?: string;
  workDistance?: string;
  recovery?: string;
}

export interface GroupPrescription {
  title: string;
  details: string;
  rawText?: string;
  workoutCategory?: WorkoutCategory;
  primaryPaceZone?: PaceZone;
  intensityPct?: number | null;
  structured?: StructuredCellFields;
}

export interface DisciplineDayDetails {
  practiceTime?: string;
  location?: string;
  isOyo?: boolean;
  workoutCategory?: WorkoutCategory;
  primaryPaceZone?: PaceZone;
  routines?: string[];
  practiceFlow?: PracticeFlowBlock[];
  stridesRx?: string;
  coachNotes?: string;
}

/** @deprecated Legacy step node shape; normalized to `RunWorkoutNode` on load. */
export interface LegacyStructuredStepNode {
  id: string;
  kind: 'step' | 'repeat';
  phase?: 'Warmup' | 'Active' | 'Recovery' | 'Rest' | 'Cooldown';
  durationType?: 'time' | 'distance' | 'open';
  durationValue?: number;
  paceZone?: PaceZone;
  repeatCount?: number;
  children?: LegacyStructuredStepNode[];
}

export type StructuredStepNode = RunWorkoutNode;

export interface Workout {
  id: string;
  programId?: string;
  workoutDate: string; // YYYY-MM-DD
  seasonId: string;
  athleteId?: string | null;
  weekNum: number;
  phase: SeasonPhase | string;
  practiceTime: string;
  location: string;
  isOyo: boolean;
  workoutCategory: WorkoutCategory;
  primaryPaceZone: PaceZone;
  repDistanceM: number | null;
  groupPrescriptions: Partial<Record<AnyTrainingGroup, GroupPrescription>>;
  structuredSteps: StructuredStepNode[];
  stridesRx: string;
  routines: string[];
  practiceFlow?: PracticeFlowBlock[];
  customAthletePaces: Record<string, string>;
  coachNotes: string;
  disciplineDetails?: Partial<Record<DisciplineId, DisciplineDayDetails>>;
}

export interface RaceResult {
  id: string;
  programId?: string;
  raceDate: string;
  seasonId: string;
  meetName: string;
  distance: string;
  athleteId: string;
  formattedTime: string;
  timeSeconds: number;
  calculatedVdot: number | null;
  teamPlace: number | null;
  isPr: boolean;
  isSb: boolean;
  countForVdot: boolean;
  notes: string;
}

export interface WorkoutLog {
  id: string;
  programId?: string;
  logDate: string; // YYYY-MM-DD
  seasonId: string;
  workoutId: string | null;
  athleteId: string;
  trainingGroup: string;
  completionStatus: CompletionStatus;
  actualMinutes: number | null;
  actualMiles: number | null;
  actualMeters?: number | null;
  highIntensityMeters?: number | null;
  rpe: number | null;
  feelRating: number | null;
  splitsHit: string;
  routinesCompleted: string[];
  injuryFlag: InjuryFlag;
  injuryBodyParts: string[];
  injuryAcknowledgedAt: string | null;
  injuryAcknowledgedBy: string | null;
  notes: string;
  coachFeedback?: string;
  coachFeedbackAt?: string | null;
  source: 'manual' | 'strava' | 'garmin' | 'intervals';
  externalActivityId: string | null;
  checkInPending: boolean;
  updatedAt: string;
}

export type EventCategory =
  | 'Call-Out Meeting'
  | 'Banquet'
  | 'Team Meeting'
  | 'Team Dinner'
  | 'Parent Meeting'
  | 'Fundraiser'
  | 'Camp / Clinic'
  | 'Other'
  | (string & {});

export type EventTransportPolicy =
  | 'none'
  | 'team_bus'
  | 'bus_optional'
  | 'self_transport'
  | 'carpool';

export interface EventTimelineItem {
  id: string;
  time: string;
  title: string;
  notes?: string;
}

export interface EventAdditionalInfo {
  attire?: string;
  mealInfo?: string;
  costInfo?: string;
  parkingInfo?: string;
  whatToBring?: string;
  contactInfo?: string;
  externalUrl?: string;
  externalUrlLabel?: string;
}

export interface TeamEvent {
  id: string;
  programId?: string;
  seasonId: string;
  athleteId?: string | null;
  eventDate: string;
  eventType: 'Meet' | 'Team Event';
  meetType?: MeetType;
  eventCategory?: EventCategory;
  title: string;
  startTime?: string;
  endTime?: string;
  includeParents?: boolean;
  rsvpEnabled?: boolean;
  rsvpDeadline?: string | null;
  transportPolicy?: EventTransportPolicy;
  transportDetails?: string;
  timeline?: EventTimelineItem[];
  additionalInfo?: EventAdditionalInfo;
  raceDistance?: string;
  goalTime?: string;
  location: string;
  busTime: string;
  raceSchedule: string;
  isIndoor: boolean;
  eventsOffered: string[];
  relayRosters: Record<string, string[]>;
  notes: string;
}

export interface EventRsvp {
  id: string;
  eventId: string;
  athleteId: string;
  rsvpStatus: string;
  transportMode: string;
  registeredEvents: string[];
  guestCount: number;
  notes: string;
  updatedAt: string;
}

export interface PlanTemplateDay {
  dayOffset: number; // 0 = Monday .. 6 = Sunday, 7+ for multi-week
  practiceTime: string;
  location: string;
  isOyo: boolean;
  workoutCategory: WorkoutCategory;
  primaryPaceZone: PaceZone;
  repDistanceM: number | null;
  groupPrescriptions: Partial<Record<AnyTrainingGroup, GroupPrescription>>;
  structuredSteps: StructuredStepNode[];
  stridesRx: string;
  routines: string[];
  practiceFlow?: PracticeFlowBlock[];
  coachNotes: string;
}

export interface PlanTemplate {
  id: string;
  programId?: string;
  name: string;
  sport: SeasonSport;
  durationWeeks: number;
  days: PlanTemplateDay[];
  updatedAt?: string;
}

export interface TeamInviteCode {
  code: string;
  programId?: string;
  targetRole: 'athlete' | 'parent' | 'coach' | 'program_owner';
  targetAthleteId?: string | null;
  seasonId: string | null;
  maxUses: number | null;
  usesCount: number;
  expiresAt: string | null;
  isActive: boolean;
}

export interface ParentAthleteLink {
  id: string;
  programId: string;
  parentUserId: string;
  parentName?: string;
  parentEmail?: string;
  athleteId: string;
  athleteName?: string;
  trainingGroup?: string;
  gradYear?: number | null;
  relationship: string;
  createdAt: string;
}

export interface ParentInviteSummary {
  code: string;
  athleteId: string;
  athleteName?: string;
  expiresAt: string | null;
}

export type MessageThreadType = 'team' | 'group' | 'direct';

export interface MessageThread {
  id: string;
  programId: string;
  threadType: MessageThreadType;
  title: string;
  targetGroup: string | null;
  athleteId: string | null;
  allowAthleteReplies: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TeamMessage {
  id: string;
  programId: string;
  threadId: string;
  senderUserId: string;
  senderRole: 'coach' | 'admin' | 'athlete';
  senderName: string;
  body: string;
  retractedAt: string | null;
  retractedBy: string | null;
  flaggedAt: string | null;
  flaggedBy: string | null;
  flagReason: string;
  flagResolvedAt: string | null;
  flagResolvedBy: string | null;
  createdAt: string;
}

export interface MessageRead {
  threadId: string;
  userId: string;
  lastReadAt: string;
}

export interface WeatherForecastDay {
  date: string; // YYYY-MM-DD
  tempF: number;
  precipProb: number;
  weatherCode: number;
  summary: string;
}

export interface ReleaseEntry {
  version: string;
  date: string;
  title: string;
  highlights: string[];
}

export type AnnouncementPriority = 'normal' | 'urgent';

export interface TeamAnnouncement {
  id: string;
  programId?: string;
  title: string;
  body: string;
  priority: AnnouncementPriority;
  isPinned: boolean;
  notifyAthletes: boolean;
  targetGroups: string[];
  authorName: string;
  expiresAt: string | null;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AnnouncementRead {
  announcementId: string;
  userId: string;
  programId?: string;
  openedAt: string;
  dismissedAt: string | null;
}

export interface ProgramMemberProfile {
  userId: string;
  email: string;
  role: UserRole;
  programId?: string | null;
  athleteId: string | null;
  coachId: string | null;
  displayName: string;
}

export type JoinRequestStatus = 'pending' | 'approved' | 'rejected';

export interface RosterJoinRequest {
  id: string;
  programId: string;
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  gradYear: number | null;
  gender: 'F' | 'M' | 'X';
  disciplines: DisciplineId[];
  notes: string;
  status: JoinRequestStatus;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  linkedAthleteId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DomainJoinEligibility {
  eligible: boolean;
  multipleProgramsForDomain?: boolean;
  domain?: string;
  programId?: string;
  teamName?: string;
  teamSubtitle?: string;
  coachingMode?: CoachingMode;
  enabledDisciplines?: DisciplineId[];
  existingRequest?: RosterJoinRequest | null;
}

export interface InviteSignInHint {
  valid: boolean;
  targetRole?: 'athlete' | 'parent' | 'coach' | 'program_owner';
  teamName?: string | null;
  isPersonalInvite?: boolean;
  requireStudentEmailDomain?: boolean;
  allowedJoinDomains?: string[];
}

export interface AppDataset {
  seasons: Season[];
  coaches: Coach[];
  athletes: Athlete[];
  vdotTable: VdotEntry[];
  routines: Routine[];
  workouts: Workout[];
  results: RaceResult[];
  workoutLogs: WorkoutLog[];
  events: TeamEvent[];
  eventRsvps: EventRsvp[];
  planTemplates: PlanTemplate[];
  inviteCodes: TeamInviteCode[];
  announcements?: TeamAnnouncement[];
  announcementReads?: AnnouncementRead[];
  memberProfiles?: ProgramMemberProfile[];
  joinRequests?: RosterJoinRequest[];
  teamSettings?: TeamSettings;
  subscription?: ProgramSubscription | null;
}

export type BillingPlanTier =
  | 'hs_standard'
  | 'hs_program'
  | 'adult_starter'
  | 'adult_pro';

export type BillingInterval = 'monthly' | 'seasonal' | 'annual' | 'comped';

export type BillingStatus =
  | 'trialing'
  | 'active'
  | 'grace'
  | 'paused'
  | 'expired'
  | 'comped';

export interface ProgramSubscription {
  programId: string;
  ownerUserId: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  stripePriceId: string | null;
  planTier: BillingPlanTier;
  billingInterval: BillingInterval;
  status: BillingStatus;
  athleteLimit: number | null;
  promoCodeUsed: string | null;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  pausedAt: string | null;
  cancelAtPeriodEnd: boolean;
  updatedAt: string;
}
