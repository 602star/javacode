export type ReleaseChannel = "stable" | "beta";

export type ManifestAssetEntry = {
  name: string;
  sha256: string;
  size: number;
};

export type ReleaseManifest = {
  schemaVersion: number;
  version: string;
  channel: ReleaseChannel;
  minUpdaterVersion: string;
  nodeModulesAbi?: string;
  builtAt?: string;
  commit?: string;
  assets: Record<string, ManifestAssetEntry>;
};

export type ReleaseAsset = {
  name: string;
  size: number;
  /** GitHub API asset endpoint 或下载地址 */
  apiUrl: string;
  browserDownloadUrl: string;
};

export type ReleaseMetadata = {
  tagName: string;
  version: string;
  name: string;
  body: string;
  prerelease: boolean;
  publishedAt: string | null;
  htmlUrl: string | null;
  assets: ReleaseAsset[];
};

export interface UpdateProvider {
  readonly name: string;
  getLatestRelease(channel: ReleaseChannel): Promise<ReleaseMetadata | null>;
  getRelease(version: string): Promise<ReleaseMetadata | null>;
  downloadAsset(asset: ReleaseAsset, destination: string, maxBytes: number): Promise<void>;
}

export type UpdatePhase =
  | "idle"
  | "checking"
  | "downloading"
  | "verifying"
  | "extracting"
  | "switching"
  | "backing_up"
  | "probing"
  | "restarting"
  | "completed"
  | "failed";

export type UpdateTaskState = {
  taskId: string | null;
  action: "apply" | "rollback" | "restart" | null;
  phase: UpdatePhase;
  keepReleases?: number;
  progress: number;
  fromVersion: string | null;
  targetVersion: string | null;
  message: string;
  error: string | null;
  actor: string | null;
  startedAt: string | null;
  updatedAt: string;
  finishedAt: string | null;
  logs: Array<{ at: string; msg: string }>;
};

export type InstalledRelease = {
  version: string;
  dirName: string;
  isCurrent: boolean;
  isPrevious: boolean;
  installedAt: string | null;
  commit: string | null;
  hasServerEntry: boolean;
};
