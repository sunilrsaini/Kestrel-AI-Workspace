/**
 * Verified Pixabay CDN photography used across Kestrel.
 * All URLs are direct cdn.pixabay.com assets verified via HTTP 200 image/jpeg
 * under the Pixabay Content License.
 */
export const PIXABAY_MEDIA = {
  loginSplit:
    'https://cdn.pixabay.com/photo/2020/08/09/14/25/business-5475661_1280.jpg',
  chatHero:
    'https://cdn.pixabay.com/photo/2014/12/27/15/40/office-581131_1280.jpg',
  adminHero:
    'https://cdn.pixabay.com/photo/2016/08/12/05/06/technology-1587673_1280.jpg',
  avatars: {
    'usr-elena':
      'https://cdn.pixabay.com/photo/2017/10/18/21/36/portrait-2865605_960_720.jpg',
    'usr-marcus':
      'https://cdn.pixabay.com/photo/2015/01/08/18/29/entrepreneur-593358_1280.jpg',
    'usr-priya':
      'https://cdn.pixabay.com/photo/2017/06/09/05/17/person-2385787_960_720.jpg',
  } as Record<string, string>,
} as const;

export function resolveUserAvatarUrl(userId: string, currentUrl?: string): string {
  if (currentUrl && currentUrl.startsWith('https://cdn.pixabay.com/')) {
    return currentUrl;
  }
  return PIXABAY_MEDIA.avatars[userId] || '';
}
