/**
 * Pure-vector TypeFlow brand mark and horizontal lockup shared across public,
 * authentication, student, and admin navigation surfaces.
 *
 * Uses semantic CSS tokens so Light, Dark, and inverse dark-header surfaces
 * render crisply at any pixel density without raster assets or filter hacks.
 * Keeps its English LTR orientation in both English and Arabic UI locales.
 */

/**
 * Render the TypeFlow geometric keycap monogram lockup.
 *
 * @param {object} [props] Component properties.
 * @param {boolean} [props.compact=false] Render a slightly tighter lockup for compact bars.
 * @returns {import('react').ReactElement} Accessible brand mark element.
 */
export function BrandLogo({ compact = false }) {
  return (
    <span
      className={`brand-logo ${compact ? 'brand-logo--compact' : ''}`}
      role="img"
      aria-label="TypeFlow"
      lang="en"
      dir="ltr"
    >
      <svg
        className="brand-logo__mark"
        viewBox="0 0 256 256"
        aria-hidden="true"
        focusable="false"
      >
        <rect
          x="16"
          y="16"
          width="224"
          height="224"
          rx="56"
          fill="var(--tf-color-action-primary)"
        />
        <path
          fill="#FFFFFF"
          d="M64 60 H192 A16 16 0 0 1 208 76 A16 16 0 0 1 192 92 H132 L107.35 184 A16 16 0 0 1 91.9 196 H82.9 A12 12 0 0 1 71.35 180.9 L95.17 92 H64 A16 16 0 0 1 48 76 A16 16 0 0 1 64 60 Z"
        />
        <path
          fill="#FFFFFF"
          d="M156 110 H193 A15 15 0 0 1 208 125 A15 15 0 0 1 193 140 H171.82 L160.03 184 A16 16 0 0 1 144.58 196 H136.9 A12 12 0 0 1 125.35 180.9 L140.4 124.7 A18 18 0 0 1 156 110 Z"
        />
      </svg>
      <span className="brand-logo__wordmark" aria-hidden="true">
        TypeFlow
      </span>
    </span>
  );
}
