import type { PageId } from '@/bridge/protocol';
import { AccountPage } from '@/features/account/AccountPage';
import { AppShell } from '@/features/shell/AppShell';
import { DevicesPage } from '@/features/devices/DevicesPage';
import { HomePage } from '@/features/home/HomePage';
import { HubPage } from '@/features/hub/HubPage';
import { ModsPage } from '@/features/mods/ModsPage';
import { ProfilesPage } from '@/features/profiles/ProfilesPage';
import { ReplaysPage } from '@/features/replays/ReplaysPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { SkinsPage } from '@/features/skins/SkinsPage';
import { SpeedhackPage } from '@/features/speedhack/SpeedhackPage';
import { WikiPage } from '@/features/wiki/WikiPage';
import { WorkshopAuthorPage } from '@/features/workshop/WorkshopAuthorPage';
import { WorkshopDetailPage } from '@/features/workshop/WorkshopDetailPage';
import { WorkshopPage } from '@/features/workshop/WorkshopPage';
import { I18nProvider } from '@/i18n/context';

function renderPage(page: PageId) {
  switch (page) {
    case 'home':
      return <HomePage />;
    case 'tools':
      return <ReplaysPage />;
    case 'speedhack':
      return <SpeedhackPage />;
    case 'mods':
      return <ModsPage />;
    case 'workshop':
      return <WorkshopPage />;
    case 'workshopDetail':
      return <WorkshopDetailPage />;
    case 'workshopAuthor':
      return <WorkshopAuthorPage />;
    case 'skins':
      return <SkinsPage />;
    case 'profiles':
      return <ProfilesPage />;
    case 'account':
      return <AccountPage />;
    case 'hub':
      return <HubPage />;
    case 'devices':
      return <DevicesPage />;
    case 'wiki':
      return <WikiPage />;
    case 'settings':
      return <SettingsPage />;
  }
}

export function App() {
  return (
    <I18nProvider>
      <AppShell renderPage={renderPage} />
    </I18nProvider>
  );
}

export default App;
