'use client';

import { create } from 'zustand';
import {
  createJSONStorage,
  persist,
  type StateStorage,
} from 'zustand/middleware';
import recordedDemo from '@/fixtures/demo/recorded-demo.json';
import roleFixture from '@/fixtures/demo/role.json';
import {
  clearClientScoreCache,
  MAX_SESSION_CANDIDATES,
} from '@/lib/client/batch-queue';
import {
  getRecordedDemoPostings,
  getRecordedDemoScreenKits,
} from '@/lib/demo-match';
import type { CalibrationPick } from '@/lib/engine/calibration';
import {
  computeScorecardHash,
  deriveTopPriorities,
  normalizeScorecard,
} from '@/lib/engine/scorecard';
import type {
  Criterion,
  ImpactNode,
  Intake,
  LinkVerdict,
  ParseResult,
  Posting,
  Region,
  Scorecard,
  ScoreResponseData,
  ScreenKit,
  TraceStage,
} from '@/lib/schemas';

export type WorkflowStep =
  | 'landing'
  | 'role'
  | 'posting'
  | 'screen'
  | 'review'
  | 'brief';

export type WorkflowRouteStep = Exclude<WorkflowStep, 'landing'>;

const VALID_ROUTE_STEPS: ReadonlySet<WorkflowRouteStep> = new Set([
  'role',
  'posting',
  'screen',
  'review',
  'brief',
]);

function addVisitedStep(
  visited: ReadonlyArray<WorkflowRouteStep>,
  step: WorkflowStep,
): WorkflowRouteStep[] {
  if (step === 'landing') return [...visited];
  return visited.includes(step) ? [...visited] : [...visited, step];
}

export type CandidateQueueStatus =
  | 'queued'
  | 'parsing'
  | 'parsed_ready'
  | 'scoring'
  | 'scored'
  | 'duplicate'
  | 'parse_failed'
  | 'error';

export type CandidateDecision = 'shortlist' | 'hold' | 'pass';

export type CandidateRecord = {
  id: string;
  filename: string;
  status: CandidateQueueStatus;
  parse: ParseResult | null;
  duplicateOfId: string | null;
  duplicateOfLabel: string | null;
  scoreData: ScoreResponseData | null;
  linkVerdicts: LinkVerdict[];
  decision: CandidateDecision | null;
  scoredAgainstHash: string | null;
  traces: TraceStage[];
  errorMessage: string | null;
  retryable: boolean;
  attempts: number;
  addedAt: string;
};

export type PostingTracesState = {
  baseline: Partial<Record<Region, TraceStage[]>>;
  rewritten: Partial<Record<Region, TraceStage[]>>;
};

export type ProoflineState = {
  activeStep: WorkflowStep;
  visitedSteps: WorkflowRouteStep[];
  jd: string;
  hmNotes: string;
  intake: Intake | null;
  framingAnswers: Record<string, string>;
  scorecard: Scorecard | null;
  candidates: CandidateRecord[];
  selectedCandidateId: string | null;
  weightsOverride: Record<string, number> | null;
  calibrationPicks: CalibrationPick[];
  proofLensCollapsed: boolean;
  postingRegion: Region;
  postingsScorecardHash: string | null;
  baselinePostings: Partial<Record<Region, Posting>>;
  rewrittenPostings: Partial<Record<Region, Posting>>;
  postingVersionView: 'v1' | 'v2';
  postingTraces: PostingTracesState;
  screenKits: Record<string, ScreenKit>;
  screenKitTraces: Record<string, TraceStage[]>;
  traces: TraceStage[];
  scoredCount: number;
  persistWarning: string | null;
  hasHydrated: boolean;

  setActiveStep: (step: WorkflowStep) => void;
  setJd: (jd: string) => void;
  setHmNotes: (hmNotes: string) => void;
  loadRoleFixture: () => void;
  loadSampleDemo: (targetStep?: WorkflowRouteStep) => void;
  setIntake: (intake: Intake, trace?: TraceStage[]) => void;
  setFramingAnswer: (questionId: string, answer: string) => void;
  setScorecard: (scorecard: Scorecard, trace?: TraceStage[]) => void;
  updateScorecardMeta: (patch: { summary?: string; roleTitle?: string }) => void;
  updateCriterion: (
    criterionId: string,
    patch: Partial<Omit<Criterion, 'id'>>,
  ) => void;
  addCriterion: () => void;
  removeCriterion: (criterionId: string) => void;
  updateImpactNode: (
    nodeId: string,
    patch: Partial<Omit<ImpactNode, 'id'>>,
  ) => void;
  normalizeDraftScorecard: () => void;
  lockScorecard: () => Scorecard | null;
  unlockScorecard: () => void;
  enqueueCandidates: (
    entries: ReadonlyArray<{ id: string; filename: string }>,
  ) => { acceptedIds: string[]; cappedCount: number };
  updateCandidate: (
    candidateId: string,
    patch: Partial<Omit<CandidateRecord, 'id'>>,
    appendTraces?: TraceStage[],
  ) => void;
  removeCandidate: (candidateId: string) => void;
  clearCandidates: () => void;
  setSelectedCandidateId: (candidateId: string | null) => void;
  setCandidateDecision: (
    candidateId: string,
    decision: CandidateDecision | null,
  ) => void;
  setWeightsOverride: (weights: Record<string, number> | null) => void;
  setCalibrationPicks: (picks: CalibrationPick[]) => void;
  resetCalibration: () => void;
  setProofLensCollapsed: (collapsed: boolean) => void;
  setPostingRegion: (region: Region) => void;
  setPostingVersionView: (view: 'v1' | 'v2') => void;
  setBaselinePosting: (
    region: Region,
    posting: Posting,
    scorecardHash: string,
    trace?: TraceStage[],
  ) => void;
  setRewrittenPosting: (
    region: Region,
    posting: Posting,
    scorecardHash: string,
    trace?: TraceStage[],
  ) => void;
  setScreenKit: (
    storeKey: string,
    screenKit: ScreenKit,
    trace?: TraceStage[],
  ) => void;
  clearPostings: () => void;
  resetRole: () => void;
  resetSession: () => void;
  setPersistWarning: (warning: string | null) => void;
  setHasHydrated: (hydrated: boolean) => void;
};

function compactPersistedPayload(serialized: string): string | null {
  try {
    const parsed = JSON.parse(serialized) as {
      state?: {
        candidates?: Array<{
          status?: string;
          parse?: { text?: string } | null;
        }>;
      };
    };
    const candidates = parsed?.state?.candidates;
    if (!Array.isArray(candidates)) return null;

    let droppedAny = false;
    for (const cand of candidates) {
      if (
        cand.status === 'scored' &&
        cand.parse &&
        typeof cand.parse.text === 'string' &&
        cand.parse.text.length > 0
      ) {
        cand.parse.text = '';
        droppedAny = true;
      }
    }
    return droppedAny ? JSON.stringify(parsed) : null;
  } catch {
    return null;
  }
}

let notifyPersistWarning: ((msg: string | null) => void) | null = null;

const safeLocalStorage: StateStorage = {
  getItem: (name) => {
    if (typeof window === 'undefined') return null;
    try {
      return window.localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem: (name, value) => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(name, value);
    } catch {
      // Spec §9: on localStorage quota overflow, drop cached raw resume text first while keeping evaluations.
      const compacted = compactPersistedPayload(value);
      if (compacted) {
        try {
          window.localStorage.setItem(name, compacted);
          queueMicrotask(() => {
            notifyPersistWarning?.(
              'Browser storage neared quota; raw source texts were compacted while keeping all candidate evaluations.',
            );
          });
          return;
        } catch {
          // Fall through to full in-memory fallback warning.
        }
      }
      queueMicrotask(() => {
        notifyPersistWarning?.(
          'Browser storage quota reached; session stays live in memory for this tab.',
        );
      });
    }
  },
  removeItem: (name) => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.removeItem(name);
    } catch {
      // Ignore storage removal errors in restricted browser contexts.
    }
  },
};

function recomputeDraftDerived(scorecard: Scorecard): Scorecard {
  const hash = computeScorecardHash(scorecard.criteria);
  const topPriorities = deriveTopPriorities(scorecard.criteria);
  return {
    ...scorecard,
    topPriorities,
    hash,
  };
}

function emptyPostingState() {
  return {
    postingsScorecardHash: null as string | null,
    baselinePostings: {} as Partial<Record<Region, Posting>>,
    rewrittenPostings: {} as Partial<Record<Region, Posting>>,
    postingVersionView: 'v1' as 'v1' | 'v2',
    postingTraces: {
      baseline: {} as Partial<Record<Region, TraceStage[]>>,
      rewritten: {} as Partial<Record<Region, TraceStage[]>>,
    },
  };
}

function countScoredCandidates(candidates: ReadonlyArray<CandidateRecord>): number {
  return candidates.filter(
    (c) => c.status === 'scored' && c.scoreData !== null,
  ).length;
}

export const useProoflineStore = create<ProoflineState>()(
  persist(
    (set, get) => ({
      activeStep: 'landing',
      visitedSteps: [],
      jd: '',
      hmNotes: '',
      intake: null,
      framingAnswers: {},
      scorecard: null,
      candidates: [],
      selectedCandidateId: null,
      weightsOverride: null,
      calibrationPicks: [],
      proofLensCollapsed: false,
      postingRegion: 'global_remote',
      ...emptyPostingState(),
      screenKits: {},
      screenKitTraces: {},
      traces: [],
      scoredCount: 0,
      persistWarning: null,
      hasHydrated: false,

      setActiveStep: (step) => {
        const { scorecard, scoredCount, visitedSteps } = get();
        const isLocked = Boolean(scorecard?.lockedAt);
        if ((step === 'posting' || step === 'screen') && !isLocked) {
          return;
        }
        if ((step === 'review' || step === 'brief') && scoredCount < 1) {
          return;
        }
        set({
          activeStep: step,
          visitedSteps: addVisitedStep(visitedSteps, step),
        });
      },

      setJd: (jd) => set({ jd }),

      setHmNotes: (hmNotes) => set({ hmNotes }),

      loadRoleFixture: () =>
        set({
          activeStep: 'role',
          visitedSteps: ['role'],
          jd: roleFixture.jd,
          hmNotes: roleFixture.hmNotes,
          intake: null,
          framingAnswers: {},
          scorecard: null,
          candidates: [],
          selectedCandidateId: null,
          weightsOverride: null,
          calibrationPicks: [],
          ...emptyPostingState(),
          screenKits: {},
          screenKitTraces: {},
          scoredCount: 0,
        }),

      loadSampleDemo: (targetStep = 'role') => {
        const demoCandidates: CandidateRecord[] = recordedDemo.candidates.map(
          (cand) => ({
            id: cand.id,
            filename: cand.filename,
            status: cand.status as CandidateQueueStatus,
            parse: cand.parse as ParseResult,
            duplicateOfId: cand.duplicateOfId,
            duplicateOfLabel: cand.duplicateOfLabel,
            scoreData: cand.scoreData as ScoreResponseData | null,
            linkVerdicts: (cand.linkVerdicts ?? []) as LinkVerdict[],
            decision: null,
            scoredAgainstHash: cand.scoredAgainstHash,
            traces: (cand.traces ?? []) as TraceStage[],
            errorMessage: null,
            retryable: false,
            attempts: cand.status === 'scored' ? 1 : 0,
            addedAt: recordedDemo.recordedAt,
          }),
        );
        const demoScorecard = recordedDemo.scorecard as Scorecard;
        const demoIntake = recordedDemo.intake as Intake;
        const demoTraces = (recordedDemo.traces ?? []) as TraceStage[];
        const demoPostings = getRecordedDemoPostings();
        const postingsMatch =
          demoPostings !== null &&
          demoPostings.scorecardHash === demoScorecard.hash;

        const rawDemoKits = getRecordedDemoScreenKits();
        const hydratedScreenKits: Record<string, ScreenKit> = {};
        const hydratedScreenKitTraces: Record<string, TraceStage[]> = {};
        for (const [key, entry] of Object.entries(rawDemoKits)) {
          if (entry.scorecardHash !== demoScorecard.hash) continue;
          hydratedScreenKits[key] = entry.screenKit;
          hydratedScreenKitTraces[key] = entry.traces ?? [];
        }

        set({
          activeStep: targetStep,
          visitedSteps: [targetStep],
          jd: recordedDemo.jd,
          hmNotes: recordedDemo.hmNotes,
          intake: demoIntake,
          framingAnswers: { ...recordedDemo.framingAnswers },
          scorecard: demoScorecard,
          candidates: demoCandidates,
          selectedCandidateId: null,
          weightsOverride: null,
          calibrationPicks: [],
          proofLensCollapsed: false,
          postingRegion: 'global_remote',
          ...(postingsMatch
            ? {
                postingsScorecardHash: demoScorecard.hash,
                baselinePostings: { ...demoPostings.baseline },
                // Keep v2 hidden behind Diagnose & Rewrite click on unmodified demo
                rewrittenPostings: {},
                postingVersionView: 'v1' as const,
                postingTraces: {
                  baseline: { ...demoPostings.traces.baseline },
                  rewritten: {},
                },
              }
            : emptyPostingState()),
          screenKits: hydratedScreenKits,
          screenKitTraces: hydratedScreenKitTraces,
          traces: demoTraces,
          scoredCount: countScoredCandidates(demoCandidates),
        });
      },

      setIntake: (intake, trace = []) => {
        const defaults: Record<string, string> = {};
        for (const q of intake.framingQuestions) {
          defaults[q.id] = q.recommendedOption;
        }
        set((state) => ({
          intake,
          framingAnswers: defaults,
          scorecard: null,
          candidates: [],
          selectedCandidateId: null,
          weightsOverride: null,
          calibrationPicks: [],
          ...emptyPostingState(),
          screenKits: {},
          screenKitTraces: {},
          scoredCount: 0,
          traces: [...state.traces, ...trace].slice(-40),
        }));
      },

      setFramingAnswer: (questionId, answer) =>
        set((state) => ({
          framingAnswers: {
            ...state.framingAnswers,
            [questionId]: answer,
          },
        })),

      setScorecard: (scorecard, trace = []) => {
        const normalized = normalizeScorecard(scorecard, {
          lockedAt: scorecard.lockedAt,
        });
        set((state) => ({
          scorecard: normalized,
          weightsOverride: null,
          calibrationPicks: [],
          ...(state.postingsScorecardHash !== normalized.hash
            ? {
                ...emptyPostingState(),
                screenKits: {},
                screenKitTraces: {},
              }
            : {}),
          traces: [...state.traces, ...trace].slice(-40),
        }));
      },

      updateScorecardMeta: (patch) =>
        set((state) => {
          if (!state.scorecard || state.scorecard.lockedAt) return state;
          return {
            scorecard: {
              ...state.scorecard,
              ...(patch.summary !== undefined
                ? { summary: patch.summary.slice(0, 300) }
                : {}),
              ...(patch.roleTitle !== undefined
                ? { roleTitle: patch.roleTitle.slice(0, 80) }
                : {}),
            },
          };
        }),

      updateCriterion: (criterionId, patch) =>
        set((state) => {
          if (!state.scorecard || state.scorecard.lockedAt) return state;
          const currentDealbreakers = state.scorecard.criteria.filter(
            (c) => c.dealbreaker && c.id !== criterionId,
          ).length;

          const nextCriteria = state.scorecard.criteria.map((c) => {
            if (c.id !== criterionId) return c;
            let nextDealbreaker =
              patch.dealbreaker !== undefined ? patch.dealbreaker : c.dealbreaker;
            if (nextDealbreaker && currentDealbreakers >= 3) {
              nextDealbreaker = false;
            }
            const nextPriority = nextDealbreaker
              ? 'must'
              : patch.priority !== undefined
                ? patch.priority
                : c.priority;
            const rawWeight =
              patch.weight !== undefined ? patch.weight : c.weight;
            const clampedWeight = Number.isFinite(rawWeight)
              ? Math.min(60, Math.max(0, Math.round(rawWeight)))
              : c.weight;
            const rawGateMin =
              patch.gateMin !== undefined ? patch.gateMin : c.gateMin;
            const clampedGateMin = Math.min(
              3,
              Math.max(1, Math.round(rawGateMin)),
            );

            return {
              ...c,
              ...patch,
              dealbreaker: nextDealbreaker,
              priority: nextPriority,
              weight: clampedWeight,
              gateMin: clampedGateMin,
              anchors: patch.anchors
                ? { ...c.anchors, ...patch.anchors }
                : c.anchors,
            };
          });

          return {
            scorecard: recomputeDraftDerived({
              ...state.scorecard,
              criteria: nextCriteria,
            }),
          };
        }),

      addCriterion: () =>
        set((state) => {
          if (!state.scorecard || state.scorecard.lockedAt) return state;
          if (state.scorecard.criteria.length >= 8) return state;
          const nextNum = state.scorecard.criteria.length + 1;
          const newCriterion: Criterion = {
            id: `C${nextNum}`,
            name: `New criterion ${nextNum}`,
            description: 'Describe observable delivery expected for this criterion.',
            priority: 'nice',
            dealbreaker: false,
            gateMin: 2,
            weight: 10,
            anchors: {
              a0: 'No evidence or contradicted.',
              a1: 'Mentioned without concrete delivery scope.',
              a2: 'Hands-on production delivery shown.',
              a3: 'Owned end-to-end with concrete scope or metrics.',
            },
            source: 'hm_notes',
          };
          const normalized = normalizeScorecard(
            {
              ...state.scorecard,
              criteria: [...state.scorecard.criteria, newCriterion],
            },
            { lockedAt: null },
          );
          return {
            scorecard: normalized,
          };
        }),

      removeCriterion: (criterionId) =>
        set((state) => {
          if (!state.scorecard || state.scorecard.lockedAt) return state;
          if (state.scorecard.criteria.length <= 4) return state;
          const remaining = state.scorecard.criteria.filter(
            (c) => c.id !== criterionId,
          );
          const normalized = normalizeScorecard(
            {
              ...state.scorecard,
              criteria: remaining,
            },
            { lockedAt: null },
          );
          return {
            scorecard: normalized,
          };
        }),

      updateImpactNode: (nodeId, patch) =>
        set((state) => {
          if (!state.scorecard || state.scorecard.lockedAt) return state;
          const validIds = new Set(state.scorecard.criteria.map((c) => c.id));
          const nextNodes = state.scorecard.impactNodes.map((node) => {
            if (node.id !== nodeId) return node;
            const nextCriterionIds = patch.criterionIds
              ? patch.criterionIds
                  .filter((id) => validIds.has(id))
                  .slice(0, 3)
              : node.criterionIds;
            return {
              ...node,
              ...patch,
              criterionIds:
                nextCriterionIds.length > 0
                  ? nextCriterionIds
                  : node.criterionIds,
            };
          });
          return {
            scorecard: {
              ...state.scorecard,
              impactNodes: nextNodes,
            },
          };
        }),

      normalizeDraftScorecard: () =>
        set((state) => {
          if (!state.scorecard || state.scorecard.lockedAt) return state;
          return {
            scorecard: normalizeScorecard(state.scorecard, { lockedAt: null }),
          };
        }),

      lockScorecard: () => {
        const current = get().scorecard;
        if (!current) return null;
        const locked = normalizeScorecard(current, {
          lockedAt: new Date().toISOString(),
        });
        const state = get();
        set({
          scorecard: locked,
          ...(state.postingsScorecardHash !== locked.hash
            ? {
                ...emptyPostingState(),
                screenKits: {},
                screenKitTraces: {},
              }
            : {}),
        });
        return locked;
      },

      unlockScorecard: () =>
        set((state) => {
          if (!state.scorecard) return state;
          return {
            scorecard: {
              ...state.scorecard,
              lockedAt: null,
            },
            weightsOverride: null,
            calibrationPicks: [],
            activeStep: 'role',
            visitedSteps: ['role'],
          };
        }),

      enqueueCandidates: (entries) => {
        const current = get().candidates;
        const availableSlots = Math.max(
          0,
          MAX_SESSION_CANDIDATES - current.length,
        );
        const accepted = entries.slice(0, availableSlots);
        const cappedCount = Math.max(0, entries.length - accepted.length);

        if (accepted.length === 0) {
          return { acceptedIds: [], cappedCount };
        }

        const nowIso = new Date().toISOString();
        const newRecords: CandidateRecord[] = accepted.map((entry) => ({
          id: entry.id,
          filename: entry.filename,
          status: 'queued',
          parse: null,
          duplicateOfId: null,
          duplicateOfLabel: null,
          scoreData: null,
          linkVerdicts: [],
          decision: null,
          scoredAgainstHash: null,
          traces: [],
          errorMessage: null,
          retryable: false,
          attempts: 0,
          addedAt: nowIso,
        }));

        set((state) => {
          const nextCandidates = [...state.candidates, ...newRecords];
          return {
            candidates: nextCandidates,
            scoredCount: countScoredCandidates(nextCandidates),
            selectedCandidateId:
              state.selectedCandidateId ?? newRecords[0]?.id ?? null,
          };
        });

        return {
          acceptedIds: accepted.map((e) => e.id),
          cappedCount,
        };
      },

      updateCandidate: (candidateId, patch, appendTraces = []) =>
        set((state) => {
          const nextCandidates = state.candidates.map((cand) => {
            if (cand.id !== candidateId) return cand;
            const mergedTraces =
              patch.traces !== undefined
                ? patch.traces
                : appendTraces.length > 0
                  ? [...cand.traces, ...appendTraces]
                  : cand.traces;
            return {
              ...cand,
              ...patch,
              traces: mergedTraces,
            };
          });

          return {
            candidates: nextCandidates,
            scoredCount: countScoredCandidates(nextCandidates),
            traces:
              appendTraces.length > 0
                ? [...state.traces, ...appendTraces].slice(-40)
                : state.traces,
          };
        }),

      removeCandidate: (candidateId) =>
        set((state) => {
          const nextCandidates = state.candidates.filter(
            (c) => c.id !== candidateId,
          );
          const nextScoredCount = countScoredCandidates(nextCandidates);
          return {
            candidates: nextCandidates,
            scoredCount: nextScoredCount,
            selectedCandidateId:
              state.selectedCandidateId === candidateId
                ? nextCandidates[0]?.id ?? null
                : state.selectedCandidateId,
          };
        }),

      clearCandidates: () =>
        set({
          candidates: [],
          scoredCount: 0,
          selectedCandidateId: null,
          calibrationPicks: [],
          screenKits: {},
          screenKitTraces: {},
        }),

      setSelectedCandidateId: (selectedCandidateId) =>
        set({ selectedCandidateId }),

      setCandidateDecision: (candidateId, decision) =>
        set((state) => ({
          candidates: state.candidates.map((cand) =>
            cand.id === candidateId ? { ...cand, decision } : cand,
          ),
        })),

      setWeightsOverride: (weightsOverride) => set({ weightsOverride }),

      setCalibrationPicks: (calibrationPicks) => set({ calibrationPicks }),

      resetCalibration: () =>
        set({
          weightsOverride: null,
          calibrationPicks: [],
        }),

      setProofLensCollapsed: (proofLensCollapsed) =>
        set({ proofLensCollapsed }),

      setPostingRegion: (postingRegion) => set({ postingRegion }),

      setPostingVersionView: (postingVersionView) => set({ postingVersionView }),

      setBaselinePosting: (region, posting, scorecardHash, trace = []) =>
        set((state) => {
          const sameHash = state.postingsScorecardHash === scorecardHash;
          return {
            postingsScorecardHash: scorecardHash,
            baselinePostings: {
              ...(sameHash ? state.baselinePostings : {}),
              [region]: posting,
            },
            rewrittenPostings: sameHash ? state.rewrittenPostings : {},
            postingVersionView: 'v1',
            postingTraces: {
              baseline: {
                ...(sameHash ? state.postingTraces.baseline : {}),
                [region]: trace,
              },
              rewritten: sameHash ? state.postingTraces.rewritten : {},
            },
            traces: [...state.traces, ...trace].slice(-40),
          };
        }),

      setRewrittenPosting: (region, posting, scorecardHash, trace = []) =>
        set((state) => {
          const sameHash = state.postingsScorecardHash === scorecardHash;
          return {
            postingsScorecardHash: scorecardHash,
            baselinePostings: sameHash ? state.baselinePostings : {},
            rewrittenPostings: {
              ...(sameHash ? state.rewrittenPostings : {}),
              [region]: posting,
            },
            postingVersionView: 'v2',
            postingTraces: {
              baseline: sameHash ? state.postingTraces.baseline : {},
              rewritten: {
                ...(sameHash ? state.postingTraces.rewritten : {}),
                [region]: trace,
              },
            },
            traces: [...state.traces, ...trace].slice(-40),
          };
        }),

      setScreenKit: (storeKey, screenKit, trace = []) =>
        set((state) => ({
          screenKits: {
            ...state.screenKits,
            [storeKey]: screenKit,
          },
          screenKitTraces: {
            ...state.screenKitTraces,
            [storeKey]: trace,
          },
          traces:
            trace.length > 0
              ? [...state.traces, ...trace].slice(-40)
              : state.traces,
        })),

      clearPostings: () => set({ ...emptyPostingState() }),

      resetRole: () =>
        set({
          visitedSteps: [],
          jd: '',
          hmNotes: '',
          intake: null,
          framingAnswers: {},
          scorecard: null,
          candidates: [],
          selectedCandidateId: null,
          weightsOverride: null,
          calibrationPicks: [],
          proofLensCollapsed: false,
          postingRegion: 'global_remote',
          ...emptyPostingState(),
          screenKits: {},
          screenKitTraces: {},
          traces: [],
          scoredCount: 0,
        }),

      resetSession: () => {
        clearClientScoreCache();
        set({
          activeStep: 'landing',
          visitedSteps: [],
          jd: '',
          hmNotes: '',
          intake: null,
          framingAnswers: {},
          scorecard: null,
          candidates: [],
          selectedCandidateId: null,
          weightsOverride: null,
          calibrationPicks: [],
          proofLensCollapsed: false,
          postingRegion: 'global_remote',
          ...emptyPostingState(),
          screenKits: {},
          screenKitTraces: {},
          traces: [],
          scoredCount: 0,
          persistWarning: null,
        });
        useProoflineStore.persist.clearStorage();
      },

      setPersistWarning: (persistWarning) => set({ persistWarning }),
      setHasHydrated: (hasHydrated) => set({ hasHydrated }),
    }),
    {
      name: 'proofline-store-v1',
      version: 6,
      migrate: (persistedState: unknown) => {
        const prev = (persistedState ?? {}) as Partial<ProoflineState>;
        const rawVisited = Array.isArray(prev.visitedSteps)
          ? prev.visitedSteps.filter((s): s is WorkflowRouteStep =>
              VALID_ROUTE_STEPS.has(s as WorkflowRouteStep),
            )
          : [];
        const visitedSteps =
          prev.activeStep && prev.activeStep !== 'landing'
            ? addVisitedStep(rawVisited, prev.activeStep)
            : rawVisited;
        const candidates = Array.isArray(prev.candidates)
          ? prev.candidates.map((cand) => ({
              ...cand,
              linkVerdicts: Array.isArray(cand.linkVerdicts)
                ? cand.linkVerdicts
                : [],
              decision:
                cand.decision === 'shortlist' ||
                cand.decision === 'hold' ||
                cand.decision === 'pass'
                  ? cand.decision
                  : null,
            }))
          : [];
        const validRegion: Region =
          prev.postingRegion === 'india' ||
          prev.postingRegion === 'mena_us' ||
          prev.postingRegion === 'global_remote'
            ? prev.postingRegion
            : 'global_remote';
        const postingsMatch =
          Boolean(prev.scorecard?.hash) &&
          prev.postingsScorecardHash === prev.scorecard?.hash;
        const screenKits =
          prev.screenKits && typeof prev.screenKits === 'object'
            ? prev.screenKits
            : {};
        const screenKitTraces =
          prev.screenKitTraces && typeof prev.screenKitTraces === 'object'
            ? prev.screenKitTraces
            : {};
        return {
          ...prev,
          visitedSteps,
          candidates,
          selectedCandidateId: prev.selectedCandidateId ?? null,
          weightsOverride:
            prev.weightsOverride && typeof prev.weightsOverride === 'object'
              ? prev.weightsOverride
              : null,
          calibrationPicks: Array.isArray(prev.calibrationPicks)
            ? prev.calibrationPicks
            : [],
          proofLensCollapsed: Boolean(prev.proofLensCollapsed),
          postingRegion: validRegion,
          ...(postingsMatch
            ? {
                postingsScorecardHash: prev.postingsScorecardHash ?? null,
                baselinePostings:
                  prev.baselinePostings &&
                  typeof prev.baselinePostings === 'object'
                    ? prev.baselinePostings
                    : {},
                rewrittenPostings:
                  prev.rewrittenPostings &&
                  typeof prev.rewrittenPostings === 'object'
                    ? prev.rewrittenPostings
                    : {},
                postingVersionView:
                  prev.postingVersionView === 'v2' ? 'v2' : 'v1',
                postingTraces:
                  prev.postingTraces && typeof prev.postingTraces === 'object'
                    ? {
                        baseline: prev.postingTraces.baseline ?? {},
                        rewritten: prev.postingTraces.rewritten ?? {},
                      }
                    : { baseline: {}, rewritten: {} },
              }
            : emptyPostingState()),
          screenKits,
          screenKitTraces,
          scoredCount: countScoredCandidates(candidates),
        } as ProoflineState;
      },
      storage: createJSONStorage(() => safeLocalStorage),
      partialize: (state) => ({
        activeStep: state.activeStep,
        visitedSteps: state.visitedSteps,
        jd: state.jd,
        hmNotes: state.hmNotes,
        intake: state.intake,
        framingAnswers: state.framingAnswers,
        scorecard: state.scorecard,
        candidates: state.candidates,
        selectedCandidateId: state.selectedCandidateId,
        weightsOverride: state.weightsOverride,
        calibrationPicks: state.calibrationPicks,
        proofLensCollapsed: state.proofLensCollapsed,
        postingRegion: state.postingRegion,
        postingsScorecardHash: state.postingsScorecardHash,
        baselinePostings: state.baselinePostings,
        rewrittenPostings: state.rewrittenPostings,
        postingVersionView: state.postingVersionView,
        postingTraces: state.postingTraces,
        screenKits: state.screenKits,
        screenKitTraces: state.screenKitTraces,
        traces: state.traces,
        scoredCount: state.scoredCount,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    },
  ),
);

notifyPersistWarning = (msg) => {
  if (msg) {
    useProoflineStore.getState().setPersistWarning(msg);
  }
};
