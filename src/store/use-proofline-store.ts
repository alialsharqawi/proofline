'use client';

import { create } from 'zustand';
import {
  createJSONStorage,
  persist,
  type StateStorage,
} from 'zustand/middleware';
import roleFixture from '@/fixtures/demo/role.json';
import {
  computeScorecardHash,
  deriveTopPriorities,
  normalizeScorecard,
} from '@/lib/engine/scorecard';
import type {
  Criterion,
  ImpactNode,
  Intake,
  Scorecard,
  TraceStage,
} from '@/lib/schemas';

export type WorkflowStep =
  | 'landing'
  | 'role'
  | 'posting'
  | 'screen'
  | 'review'
  | 'brief';

export type ProoflineState = {
  activeStep: WorkflowStep;
  jd: string;
  hmNotes: string;
  intake: Intake | null;
  framingAnswers: Record<string, string>;
  scorecard: Scorecard | null;
  traces: TraceStage[];
  scoredCount: number;
  persistWarning: string | null;
  hasHydrated: boolean;

  setActiveStep: (step: WorkflowStep) => void;
  setJd: (jd: string) => void;
  setHmNotes: (hmNotes: string) => void;
  loadRoleFixture: () => void;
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
  resetRole: () => void;
  setPersistWarning: (warning: string | null) => void;
  setHasHydrated: (hydrated: boolean) => void;
};

let lastPersistError: string | null = null;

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
      lastPersistError = null;
    } catch {
      lastPersistError =
        'Browser storage quota reached; session stays live in memory for this tab.';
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

export const useProoflineStore = create<ProoflineState>()(
  persist(
    (set, get) => ({
      activeStep: 'landing',
      jd: '',
      hmNotes: '',
      intake: null,
      framingAnswers: {},
      scorecard: null,
      traces: [],
      scoredCount: 0,
      persistWarning: null,
      hasHydrated: false,

      setActiveStep: (step) => {
        const { scorecard, scoredCount } = get();
        const isLocked = Boolean(scorecard?.lockedAt);
        if ((step === 'posting' || step === 'screen') && !isLocked) {
          return;
        }
        if ((step === 'review' || step === 'brief') && scoredCount < 1) {
          return;
        }
        set({ activeStep: step, persistWarning: lastPersistError });
      },

      setJd: (jd) => set({ jd, persistWarning: lastPersistError }),

      setHmNotes: (hmNotes) =>
        set({ hmNotes, persistWarning: lastPersistError }),

      loadRoleFixture: () =>
        set({
          activeStep: 'role',
          jd: roleFixture.jd,
          hmNotes: roleFixture.hmNotes,
          intake: null,
          framingAnswers: {},
          scorecard: null,
          persistWarning: lastPersistError,
        }),

      setIntake: (intake, trace = []) => {
        const defaults: Record<string, string> = {};
        for (const q of intake.framingQuestions) {
          defaults[q.id] = q.recommendedOption;
        }
        set((state) => ({
          intake,
          framingAnswers: defaults,
          scorecard: null,
          traces: [...state.traces, ...trace].slice(-25),
          persistWarning: lastPersistError,
        }));
      },

      setFramingAnswer: (questionId, answer) =>
        set((state) => ({
          framingAnswers: {
            ...state.framingAnswers,
            [questionId]: answer,
          },
          persistWarning: lastPersistError,
        })),

      setScorecard: (scorecard, trace = []) => {
        const normalized = normalizeScorecard(scorecard, {
          lockedAt: scorecard.lockedAt,
        });
        set((state) => ({
          scorecard: normalized,
          traces: [...state.traces, ...trace].slice(-25),
          persistWarning: lastPersistError,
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
            persistWarning: lastPersistError,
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
            persistWarning: lastPersistError,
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
            persistWarning: lastPersistError,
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
            persistWarning: lastPersistError,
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
            persistWarning: lastPersistError,
          };
        }),

      normalizeDraftScorecard: () =>
        set((state) => {
          if (!state.scorecard || state.scorecard.lockedAt) return state;
          return {
            scorecard: normalizeScorecard(state.scorecard, { lockedAt: null }),
            persistWarning: lastPersistError,
          };
        }),

      lockScorecard: () => {
        const current = get().scorecard;
        if (!current) return null;
        const locked = normalizeScorecard(current, {
          lockedAt: new Date().toISOString(),
        });
        set({
          scorecard: locked,
          persistWarning: lastPersistError,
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
            activeStep: 'role',
            persistWarning: lastPersistError,
          };
        }),

      resetRole: () =>
        set({
          jd: '',
          hmNotes: '',
          intake: null,
          framingAnswers: {},
          scorecard: null,
          traces: [],
          scoredCount: 0,
          persistWarning: lastPersistError,
        }),

      setPersistWarning: (persistWarning) => set({ persistWarning }),
      setHasHydrated: (hasHydrated) => set({ hasHydrated }),
    }),
    {
      name: 'proofline-store-v1',
      version: 1,
      storage: createJSONStorage(() => safeLocalStorage),
      partialize: (state) => ({
        activeStep: state.activeStep,
        jd: state.jd,
        hmNotes: state.hmNotes,
        intake: state.intake,
        framingAnswers: state.framingAnswers,
        scorecard: state.scorecard,
        traces: state.traces,
        scoredCount: state.scoredCount,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    },
  ),
);
