// Curriculum and provisional product defaults recovered from teammate commit 68d311f.
// Lesson groups now come from the validated content bundle; KeyStat evidence is
// never modified so existing learner progress survives the starter reconciliation.
import { getValidatedContent } from '../generation/content.js';
import { STARTER_BADGE_DEFINITIONS } from '../gamification/rules.js';

export async function seedStarter(database) {
  const content = await getValidatedContent();
  await database.$transaction(async tx => {
    for (const group of content.keyGroups) {
      const values = {
        id: group.id,
        name: group.name,
        keys: group.keys.join(''),
        prerequisiteId: group.prerequisiteId,
      };
      await tx.keyGroup.upsert({
        where: { id: group.id },
        create: values,
        update: {
          name: values.name,
          keys: values.keys,
          prerequisiteId: values.prerequisiteId,
        },
      });
    }
    await tx.settingVersion.upsert({ where: { id: 'teammate-migration-v1' }, update: {}, create: {
      id: 'teammate-migration-v1', values: {
        accuracyGate: 95, alpha: 0.2, masteryAccuracy: 97, masteryAttempts: 30, masteryLatencySamples: 30, masterySessions: 2,
        latencyCutoffMs: 2000, maxKeystrokes: 5000, maxWpm: 250, clockToleranceMs: 3000,
        minimumRewardMs: 1000, xpPerLevel: 500, xpFormula: 'floor(finalCorrect * rawAccuracy / 100)',
        logRetentionDays: 30, sessionExpiryMs: 3600000,
      },
    } });
    if (tx.badge?.upsert) {
      for (const badge of STARTER_BADGE_DEFINITIONS) {
        await tx.badge.upsert({
          where: { code: badge.code },
          update: { name: badge.title, description: badge.description },
          create: {
            code: badge.code,
            name: badge.title,
            description: badge.description,
          },
        });
      }
    }
  });
}
