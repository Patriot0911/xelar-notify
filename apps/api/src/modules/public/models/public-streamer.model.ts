/**
 * One streamer on the public showcase. Deliberately no per-streamer numbers:
 * activity is used for ordering on the server only.
 */
export interface IPublicStreamerModel {
  twitchLogin: string;
  displayName: string;
  profileImageUrl: string | null;
  isPartner: boolean;
  /** 1-based position in the showcase (by recent activity). */
  rank: number;
  /** The most active streamer of the activity window. Only set when they actually had deliveries. */
  isTopActive: boolean;
}
