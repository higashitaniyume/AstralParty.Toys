// Virtual host URL helpers matching HybridWindow.WebResources.cs and HybridWindow.xaml.cs.

export const VIRTUAL_HOSTS = {
  app: 'https://app.aspatoys.hiynet.localhost',
  assets: 'https://assets.aspatoys.hiynet.localhost',
  skins: 'https://skins.aspatoys.hiynet.localhost',
  characters: 'https://characters.aspatoys.hiynet.localhost',
  audio: 'https://audio.aspatoys.hiynet.localhost',
  workshop: 'https://workshop.aspatoys.hiynet.localhost',
  hubAvatars: 'https://hubavatars.aspatoys.hiynet.localhost',
  background: 'https://backgrounds.aspatoys.hiynet.localhost',
} as const;

export function encodePathSegments(relative: string): string {
  return relative
    .replaceAll('\\', '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
}

export function assetUrl(relative: string): string {
  const encoded = encodePathSegments(relative);
  return encoded ? `${VIRTUAL_HOSTS.assets}/${encoded}` : '';
}

export function skinUrl(profileName: string, fileName: string): string {
  return `${VIRTUAL_HOSTS.skins}/${encodeURIComponent(profileName)}/${encodeURIComponent(fileName)}`;
}

export function workshopCoverUrl(relative: string): string {
  const encoded = encodePathSegments(relative);
  return encoded ? `${VIRTUAL_HOSTS.workshop}/${encoded}` : '';
}

export function hubAvatarUrl(relative: string): string {
  const encoded = encodePathSegments(relative);
  return encoded ? `${VIRTUAL_HOSTS.hubAvatars}/${encoded}` : '';
}

export function backgroundUrl(file: string): string {
  return file ? `${VIRTUAL_HOSTS.background}/${encodeURIComponent(file)}` : '';
}

export function backgroundPendingUrl(file: string): string {
  return file ? `${VIRTUAL_HOSTS.background}/.pending/${encodeURIComponent(file)}` : '';
}

export function characterImageUrl(pkgId: string, relPath: string): string {
  const encoded = encodePathSegments(relPath);
  return pkgId && encoded ? `${VIRTUAL_HOSTS.characters}/${encodeURIComponent(pkgId)}/${encoded}` : '';
}
