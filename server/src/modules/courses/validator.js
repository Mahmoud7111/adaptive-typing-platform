/**
 * Pure course graph, prerequisite DAG, objective attainability, and alphabet/fallback
 * feasibility validator for BE-12 (SYS-58, SYS-62, SYS-63).
 *
 * Reuses pure generation feasibility checks from generation/feasibility.js and never
 * calls external LLMs, guaranteeing that optional LLM outages never block publication.
 */
import { courseValidationResponseSchema } from '@typeflow/shared';
import {
  assessFeasibility,
  isPrintableCharacter,
  uniqueCharacters,
} from '../generation/feasibility.js';

const DEFAULT_FALLBACK_ALPHABET = ['a', 's', 'd', 'f', 'j', 'k', 'l', ';', ' '];
const DIFFICULTY_LEVEL_MAP = {
  beginner: 1,
  intermediate: 2,
  advanced: 3,
};

/**
 * Validate an authored course draft's units, same-version lesson prerequisite DAG,
 * reachability, completion criteria attainability, and fallback alphabet feasibility.
 *
 * @param {object} course Draft course payload (or CourseVersion row).
 * @param {object} [content] Optional content bundle ({ themes, wordLists }) for feasibility checks.
 * @returns {{ valid: boolean, issues: Array<{ severity: 'error'|'warning', code: string, nodeId?: string, unitId?: string, message: string }> }}
 */
export function validateCourseDraft(course, content = {}) {
  const issues = [];

  if (!course || typeof course !== 'object') {
    return courseValidationResponseSchema.parse({
      valid: false,
      issues: [
        {
          severity: 'error',
          code: 'INVALID_COURSE',
          message: 'Course draft payload is missing or invalid.',
        },
      ],
    });
  }

  if (!Array.isArray(course.objectives) || course.objectives.length === 0) {
    issues.push({
      severity: 'error',
      code: 'MISSING_OBJECTIVES',
      message: 'Course must define at least one learning objective before publication.',
    });
  }

  const units = Array.isArray(course.units) ? course.units : [];
  if (units.length === 0) {
    issues.push({
      severity: 'error',
      code: 'EMPTY_COURSE',
      message: 'Course must contain at least one curriculum unit before publication.',
    });
    return courseValidationResponseSchema.parse({ valid: false, issues });
  }

  const seenUnitIds = new Set();
  const lessonMap = new Map();

  for (const unit of units) {
    const unitId = String(unit?.id ?? '');
    if (!unitId) {
      issues.push({
        severity: 'error',
        code: 'INVALID_UNIT_ID',
        message: 'Every unit must define a non-empty identifier.',
      });
      continue;
    }

    if (seenUnitIds.has(unitId)) {
      issues.push({
        severity: 'error',
        code: 'DUPLICATE_UNIT_ID',
        unitId,
        message: `Duplicate unit ID "${unitId}" detected.`,
      });
    } else {
      seenUnitIds.add(unitId);
    }

    const lessons = Array.isArray(unit.lessons) ? unit.lessons : [];
    if (lessons.length === 0) {
      issues.push({
        severity: 'error',
        code: 'EMPTY_UNIT',
        unitId,
        message: `Unit "${unit.title || unitId}" must contain at least one lesson.`,
      });
    }

    for (const lesson of lessons) {
      const lessonId = String(lesson?.id ?? '');
      if (!lessonId) {
        issues.push({
          severity: 'error',
          code: 'INVALID_NODE_ID',
          unitId,
          message: `Unit "${unit.title || unitId}" contains a lesson with a missing ID.`,
        });
        continue;
      }

      if (lessonMap.has(lessonId)) {
        issues.push({
          severity: 'error',
          code: 'DUPLICATE_NODE_ID',
          nodeId: lessonId,
          unitId,
          message: `Duplicate lesson ID "${lessonId}" detected across course units.`,
        });
      } else {
        lessonMap.set(lessonId, { lesson, unitId });
      }
    }
  }

  // Track cumulative unlocked alphabet across ordered lessons for fallback feasibility.
  const cumulativeKeys = new Set();

  for (const [lessonId, { lesson, unitId }] of lessonMap.entries()) {
    const prereqs = Array.isArray(lesson.prerequisites) ? lesson.prerequisites : [];
    for (const prereqId of prereqs) {
      if (prereqId === lessonId) {
        issues.push({
          severity: 'error',
          code: 'CYCLE_DETECTED',
          nodeId: lessonId,
          unitId,
          message: `Lesson "${lesson.title || lessonId}" cannot reference itself as a prerequisite.`,
        });
      } else if (!lessonMap.has(prereqId)) {
        issues.push({
          severity: 'error',
          code: 'UNKNOWN_PREREQUISITE',
          nodeId: lessonId,
          unitId,
          message: `Lesson "${lesson.title || lessonId}" references unknown or cross-version prerequisite "${prereqId}".`,
        });
      }
    }

    // Validate completion criteria attainability
    const criteria = lesson.completionCriteria;
    if (criteria) {
      if (
        typeof criteria.minAccuracy === 'number' &&
        (criteria.minAccuracy < 50 || criteria.minAccuracy > 100)
      ) {
        issues.push({
          severity: 'error',
          code: 'INVALID_COMPLETION_POLICY',
          nodeId: lessonId,
          unitId,
          message: `Lesson "${lesson.title || lessonId}" has unattainable minAccuracy (${criteria.minAccuracy}%). Must be between 50% and 100%.`,
        });
      }
      if (
        typeof criteria.targetWpm === 'number' &&
        (criteria.targetWpm < 0 || criteria.targetWpm > 250)
      ) {
        issues.push({
          severity: 'error',
          code: 'INVALID_COMPLETION_POLICY',
          nodeId: lessonId,
          unitId,
          message: `Lesson "${lesson.title || lessonId}" has unattainable targetWpm (${criteria.targetWpm}).`,
        });
      }
    } else if (lesson.type === 'checkpoint') {
      issues.push({
        severity: 'warning',
        code: 'MISSING_CHECKPOINT_TARGET',
        nodeId: lessonId,
        unitId,
        message: `Checkpoint "${lesson.title || lessonId}" does not define explicit accuracy/WPM criteria.`,
      });
    }

    // Alphabet & fallback feasibility validation via generation/feasibility.js
    const introduced = Array.isArray(lesson.keysIntroduced) ? lesson.keysIntroduced : [];
    let hasInvalidKey = false;
    for (const key of introduced) {
      if (typeof key !== 'string' || key.length !== 1 || !isPrintableCharacter(key)) {
        hasInvalidKey = true;
        issues.push({
          severity: 'error',
          code: 'IMPOSSIBLE_FALLBACK',
          nodeId: lessonId,
          unitId,
          message: `Lesson "${lesson.title || lessonId}" introduces invalid or non-printable key token ${JSON.stringify(key)}.`,
        });
      } else {
        cumulativeKeys.add(key);
      }
    }

    if (!hasInvalidKey) {
      const lessonAlphabet =
        cumulativeKeys.size > 0
          ? uniqueCharacters([...cumulativeKeys, ' '])
          : DEFAULT_FALLBACK_ALPHABET;
      const focusKeys = uniqueCharacters(introduced.filter((k) => k !== ' '));
      const feasibility = assessFeasibility(
        {
          allowedCharacters: lessonAlphabet,
          focusKeys,
          focusPairs: [],
          coverageKeys: focusKeys,
          length: { min: 20, target: 60, max: 180 },
          wordListIds: [],
          difficulty: DIFFICULTY_LEVEL_MAP[lesson.difficulty || course.level] ?? 1,
        },
        content,
      );

      if (!feasibility.ok) {
        issues.push({
          severity: 'error',
          code: 'IMPOSSIBLE_FALLBACK',
          nodeId: lessonId,
          unitId,
          message: `Lesson "${lesson.title || lessonId}" failed alphabet/fallback feasibility: ${feasibility.errors
            .map((e) => e.message)
            .join('; ')}`,
        });
      }
    }
  }

  // 3-color DFS cycle detection over same-version prerequisite edges
  const visitState = new Map();
  const cycleNodes = new Set();

  function dfs(nodeId) {
    const state = visitState.get(nodeId) || 0;
    if (state === 1) {
      cycleNodes.add(nodeId);
      return true;
    }
    if (state === 2) return false;

    visitState.set(nodeId, 1);
    const entry = lessonMap.get(nodeId);
    const prereqs = Array.isArray(entry?.lesson?.prerequisites)
      ? entry.lesson.prerequisites
      : [];
    for (const prereqId of prereqs) {
      if (lessonMap.has(prereqId) && prereqId !== nodeId) {
        if (dfs(prereqId)) {
          cycleNodes.add(nodeId);
        }
      }
    }
    visitState.set(nodeId, 2);
    return false;
  }

  for (const lessonId of lessonMap.keys()) {
    if (!visitState.has(lessonId)) {
      dfs(lessonId);
    }
  }

  for (const nodeId of cycleNodes) {
    const entry = lessonMap.get(nodeId);
    issues.push({
      severity: 'error',
      code: 'CYCLE_DETECTED',
      nodeId,
      unitId: entry?.unitId,
      message: `Prerequisite cycle detected involving lesson "${entry?.lesson?.title || nodeId}".`,
    });
  }

  // Fixed-point reachability from lessons whose prerequisites can all be satisfied
  const reachable = new Set();
  let changed = true;
  while (changed) {
    changed = false;
    for (const [lessonId, { lesson }] of lessonMap.entries()) {
      if (reachable.has(lessonId)) continue;
      const prereqs = Array.isArray(lesson.prerequisites) ? lesson.prerequisites : [];
      if (prereqs.every((prereqId) => reachable.has(prereqId))) {
        reachable.add(lessonId);
        changed = true;
      }
    }
  }

  for (const [lessonId, { lesson, unitId }] of lessonMap.entries()) {
    if (!reachable.has(lessonId) && !cycleNodes.has(lessonId)) {
      issues.push({
        severity: 'error',
        code: 'UNREACHABLE_NODE',
        nodeId: lessonId,
        unitId,
        message: `Lesson "${lesson.title || lessonId}" is unreachable because one or more prerequisites cannot be satisfied.`,
      });
    }
  }

  const hasErrors = issues.some((issue) => issue.severity === 'error');
  return courseValidationResponseSchema.parse({
    valid: !hasErrors,
    issues,
  });
}
