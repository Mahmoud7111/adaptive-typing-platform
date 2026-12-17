/** Formats a persisted User row into the owner-visible public user DTO. */
export function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name ?? null,
    username: user.username ?? null,
    experienceLevel: user.experienceLevel ?? 'beginner',
    authProvider: user.authProvider ?? 'local',
    hasPassword: Boolean(user.passwordHash),
    role: user.role.toLowerCase(),
    timezone: user.timezone,
    targetWpm: user.targetWpm,
    dailyGoalMinutes: user.dailyGoalMinutes,
    largeText: user.largeText,
    reducedPressure: user.reducedPressure,
    xp: user.xp,
    level: user.level,
    streak: user.streak,
    preferences: {
      themePreference: user.themePreference,
      uiLocale: user.uiLocale,
    },
  };
}
