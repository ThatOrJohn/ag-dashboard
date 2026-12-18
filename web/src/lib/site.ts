// Site name and mark, shared by the masthead (Base.astro) and the share images (og.ts).
export const SITE_NAME = "Ag Dashboard";

/** The mark: crop rows running to the horizon under a sun. public/icon.svg is the same drawing. */
export function markSvg(bg: string, fg: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80">
  <rect width="80" height="80" rx="12" fill="${bg}"/>
  <g fill="${fg}">
    <circle cx="54" cy="22" r="10"/>
    <path d="M10 28Q31 28 48 37Q41 38 34 41Q23 36 10 36Z"/>
    <path d="M10 42Q19 42 26 45L10 55Z"/>
    <path d="M10 63Q35 40 70 40V45Q39 47 21 70H10Z"/>
    <path d="M30 70Q45 51 70 50V55Q51 58 43 70Z"/>
    <path d="M52 70Q59 62 70 61V70Z"/>
  </g>
</svg>`;
}

export const AUTHOR = "John Walley";
export const REPO_URL = "https://github.com/ThatOrJohn/ag-dashboard";
