export interface User {
  id: string;
  email: string;
  name: string;
  created_at: string;
  avatar_url?: string;
  verified: boolean;
  role: string;
}

export interface AuthState {
  user: User | null;
  isLoading: boolean;
}

export interface RegisterUserData {
  name: string;
  email: string;
  password: string;
  passwordConfirmation: string;
}

export interface LoginUserData {
  email: string;
  password: string;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface Dataset {
  id: number;
  name: string;
  source_path: string;
  item_count: number;
  hash: string;
  createdAt: string;
  user_id?: string;
  scorer_weights?: ScorerWeights | null;
}

export interface Result {
  id: number;
  run_id: number;
  idx: number;
  question: string;
  expected: string | null;
  response: string | null;
  score: number | null;
  flaw: string | null;
  reason: string | null;
  latency_ms: number | null;
}

export interface PromptVersionSummary {
  id: number;
  registry_id: number;
  version_number: number | null;
  content_hash: string;
  deleted: boolean;
}

export interface Run {
  id: number;
  dataset_id: number;
  model: string;
  provider: string;
  provider_judge: string;
  system_prompt: string;
  prompt_version_id: number | null;
  prompt_version?: PromptVersionSummary | null;
  scorer_weights?: ScorerWeights | null;
  judge_model: string;
  avg_score: number | null;
  total: number;
  created_at: string;
  status?: string;
  datasetName?: string;
  cost_usd?: number | null;
  pricing?: string | null;
  results?: Result[];
}

export interface ScorerWeights {
  rule: number;
  llm: number;
  semantic: number;
}

export interface RunData {
  dataset_id: number;
  model: string;
  system_prompt: string;
  prompt_version_id?: number;
  judge_model: string;
  provider: string;
  judge_provider: string;
  ollama_base_url?: string;
  ollama_base_url_judge?: string;
  scorer_weights?: ScorerWeights;
}

export interface ProviderCredential {
  id: number;
  provider: string;
  base_url: string | null;
  is_active: boolean;
  created_at: string;
}

export interface ComparisonRun {
  id: number;
  dataset_id: number;
  dataset_name: string;
  model: string;
  provider: string;
  judge_model: string;
  avg_score: number | null;
  total: number;
  cost_usd: number | null;
  unpriced: boolean;
  prompt_version?: PromptVersionSummary | null;
  scorer_weights?: ScorerWeights | null;
}

export interface ComparisonRow {
  idx: number;
  question: string;
  expected: string | null;
  response_a: string | null;
  response_b: string | null;
  reason_a: string | null;
  reason_b: string | null;
  score_a: number | null;
  score_b: number | null;
  score_delta: number | null;
  status:
    "improved" | "regressed" | "unchanged" | "only_a" | "only_b" | "no_score";
  response_diff: string;
}

export interface ComparisonMetrics {
  pass_rate_a: number;
  pass_rate_b: number;
  pass_rate_delta: number;
  scored_a: number;
  scored_b: number;
  failures_a: number;
  failures_b: number;
  score_delta: number | null;
  cost_delta: number | null;
}

export interface RunComparison {
  run_a: ComparisonRun;
  run_b: ComparisonRun;
  same_dataset: boolean;
  metrics: ComparisonMetrics;
  regression: {
    regressed: boolean;
    delta: number | null;
    threshold: number;
  };
  rows: ComparisonRow[];
}

export interface UsageTotals {
  runs: number;
  prompt_tokens: number;
  completion_tokens: number;
  cost_usd: number;
  unpriced_runs: number;
  estimated: boolean;
}

export interface UsageDataset {
  dataset_id: number;
  dataset_name: string;
  runs: number;
  prompt_tokens: number;
  completion_tokens: number;
  cost_usd: number;
  unpriced_runs: number;
}

export interface UsageDay {
  date: string;
  runs: number;
  tokens: number;
  cost_usd: number;
}

export interface UsageSummary {
  days: number;
  totals: UsageTotals;
  datasets: UsageDataset[];
  daily: UsageDay[];
}

export interface TokenUsage {
  prompt_tokens: number;
  completion_tokens: number;
  cost_usd: number | null;
  input_cost_per_1m: number | null;
  output_cost_per_1m: number | null;
  cached_tokens: number;
  reasoning_tokens: number;
  total_latency_s: number;
  total_attempts: number;
  usage_estimated: boolean;
  pricing: "estimated" | "unknown";
}

export type RunState = {
  item: number;
  total: number;
  status: "idle" | "running" | "judge" | "complete";
  completeColor?: string;
};
