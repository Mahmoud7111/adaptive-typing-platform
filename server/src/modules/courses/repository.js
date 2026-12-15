/**
 * Course persistence queries. Each published version is read as a stable snapshot;
 * database clients may be transaction-scoped when a caller needs atomic writes.
 */
/**
 * Build course queries over the provided Prisma client or transaction client.
 * @param {object} database Prisma client used by the caller.
 * @returns {object} Published-content, enrollment, and owned-path persistence methods.
 */
export function createCourseRepository(database) {
  return {
    /**
     * List public course snapshots according to the requested status filter.
     * Draft versions are never returned:
     * - `published` (default): only published versions
     * - `archived`: only archived versions
     * - `all`: published and archived versions (service prefers published if both exist)
     */
    async listPublished({ search, level, topic, tag, status = 'published' } = {}) {
      const normalizedSearch = typeof search === 'string' ? search.trim() : '';
      const normalizedTag = typeof tag === 'string' ? tag.trim().toLowerCase() : '';

      // Base version filter excludes drafts and applies level, topic, and tag constraints.
      const baseVersionWhere = {
        status:
          status === 'all'
            ? { in: ['published', 'archived'] }
            : status === 'archived'
              ? 'archived'
              : 'published',
      };
      if (level && level !== 'all') {
        baseVersionWhere.level = level;
      }
      if (topic && topic !== 'all') {
        baseVersionWhere.topic = topic;
      }
      if (normalizedTag) {
        baseVersionWhere.tags = { array_contains: [normalizedTag] };
      }

      // When searching, match either the course slug (with a version matching base filters)
      // or a version's title, description, keyFocus, or tags. Keeping baseVersionWhere
      // separate ensures slug-only matches still include their visible version snapshot.
      const where = normalizedSearch
        ? {
            OR: [
              {
                slug: { contains: normalizedSearch, mode: 'insensitive' },
                versions: { some: baseVersionWhere },
              },
              {
                versions: {
                  some: {
                    ...baseVersionWhere,
                    OR: [
                      { title: { contains: normalizedSearch, mode: 'insensitive' } },
                      { description: { contains: normalizedSearch, mode: 'insensitive' } },
                      { keyFocus: { contains: normalizedSearch, mode: 'insensitive' } },
                      { tags: { array_contains: [normalizedSearch.toLowerCase()] } },
                    ],
                  },
                },
              },
            ],
          }
        : { versions: { some: baseVersionWhere } };

      return database.course.findMany({
        where,
        include: {
          versions: {
            where: baseVersionWhere,
            orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
          },
        },
        orderBy: { slug: 'asc' },
      });
    },

    /** Resolve a stable course by UUID or public slug without exposing drafts. */
    async findByIdOrSlug(identifier) {
      return database.course.findFirst({
        where: /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(identifier)
          ? { id: identifier }
          : { slug: identifier },
        include: {
          versions: {
            where: { status: { in: ['published', 'archived'] } },
            orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
          },
        },
      });
    },

    /** Read an enrollment using its retry-safe user/version identity. */
    async findEnrollmentForVersion(userId, courseVersionId) {
      return database.courseEnrollment.findUnique({
        where: { userId_courseVersionId: { userId, courseVersionId } },
        include: { course: true, courseVersion: true },
      });
    },

    /** List only rows owned by the requested authenticated user. */
    async listEnrollments(userId) {
      return database.courseEnrollment.findMany({
        where: { userId },
        include: { course: true, courseVersion: true },
        orderBy: [{ lastActiveAt: 'desc' }, { enrolledAt: 'desc' }],
      });
    },

    /** Return an enrollment only when both the row and user ID match. */
    async findOwnedEnrollment(userId, enrollmentId) {
      return database.courseEnrollment.findFirst({
        where: { id: enrollmentId, userId },
        include: { course: true, courseVersion: true },
      });
    },

    /** Persist a new enrollment and return its captured course snapshot. */
    async createEnrollment(data) {
      return database.courseEnrollment.create({
        data,
        include: { course: true, courseVersion: true },
      });
    },

    /** Atomically update an owned enrollment's completed lesson IDs and status inside a session transaction. */
    async updateEnrollmentProgress(enrollmentId, data) {
      return database.courseEnrollment.update({
        where: { id: enrollmentId },
        data,
        include: { course: true, courseVersion: true },
      });
    },

    /** List all admin course versions (drafts, published, archived) with optional filters. */
    async listAdminVersions({ search, status = 'all', level, topic } = {}) {
      const where = {};
      if (status && status !== 'all') where.status = status;
      if (level && level !== 'all') where.level = level;
      if (topic && topic !== 'all') where.topic = topic;
      if (search) {
        where.OR = [
          { title: { contains: search, mode: 'insensitive' } },
          { description: { contains: search, mode: 'insensitive' } },
          { keyFocus: { contains: search, mode: 'insensitive' } },
          { versionLabel: { contains: search, mode: 'insensitive' } },
          { course: { slug: { contains: search, mode: 'insensitive' } } },
        ];
      }
      return database.courseVersion.findMany({
        where,
        include: { course: true },
        orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
      });
    },

    /** Resolve an admin CourseVersion by version UUID, course UUID, or course slug. */
    async findAdminVersion(identifier) {
      const uuidPattern =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (uuidPattern.test(identifier)) {
        const byVersion = await database.courseVersion.findUnique({
          where: { id: identifier },
          include: { course: true },
        });
        if (byVersion) return byVersion;

        return database.courseVersion.findFirst({
          where: { courseId: identifier },
          include: { course: true },
          orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
        });
      }

      const course = await database.course.findUnique({
        where: { slug: identifier },
        include: {
          versions: {
            orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
            take: 1,
          },
        },
      });
      if (!course || !course.versions[0]) return null;
      return { ...course.versions[0], course };
    },

    /** Create a new stable Course record along with its initial draft CourseVersion. */
    async createCourseWithDraft({ slug, versionData }) {
      const course = await database.course.create({
        data: {
          slug,
          versions: {
            create: versionData,
          },
        },
        include: {
          versions: true,
        },
      });
      return { ...course.versions[0], course };
    },

    /** Create an additional CourseVersion (e.g., successor draft) under an existing Course. */
    async createCourseVersion(courseId, versionData) {
      return database.courseVersion.create({
        data: {
          ...versionData,
          courseId,
        },
        include: { course: true },
      });
    },

    /** Update an existing CourseVersion row by ID. */
    async updateCourseVersion(versionId, data) {
      return database.courseVersion.update({
        where: { id: versionId },
        data,
        include: { course: true },
      });
    },

    /** List existing version labels for a course to generate collision-free successor labels. */
    async listVersionLabels(courseId) {
      const rows = await database.courseVersion.findMany({
        where: { courseId },
        select: { versionLabel: true },
      });
      return rows.map((row) => row.versionLabel);
    },
  };
}
