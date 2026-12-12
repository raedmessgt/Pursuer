export { allocateChannelRows, DiscoveryEngine } from './engine.js'
export { DEFAULT_CHANNEL_BUDGET_SHARES, planDiscovery } from './planner.js'
export { filterCandidates } from './filters.js'
export {
  DEFAULT_RECOMMENDATION_WEIGHTS,
  feedbackAdjustmentDefault,
  rankRecommendations,
  scoreRecommendation,
} from './recommendations.js'
export { CuriosityEngine, planCuriosityBranches } from './curiosity.js'
export type {
  FeedbackSignal,
  FeedbackSignalType,
  RankedRecommendation,
  RecommendationCandidate,
  RecommendationContext,
  RecommendationRankerOptions,
  RecommendationScoreBreakdown,
  RecommendationScoringHooks,
  RecommendationWeights,
} from './recommendations.js'
export type { CuriosityBranch, CuriosityBranchPlan, CuriosityRequest, CuriosityResponse, CuriosityTrailContext } from './curiosity.js'
export type {
  ChannelBudgetShares,
  DiscoveryClient,
  DiscoveryEngineOptions,
  DiscoveryRequest,
  DiscoveryResponse,
  DiscoveryResult,
  TextDiscoveryChannel,
} from './types.js'
