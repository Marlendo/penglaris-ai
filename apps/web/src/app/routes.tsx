import { Navigate, useParams, type RouteObject } from 'react-router';
import { AppShell } from '../components/AppShell';
import { ProtectedLayout } from '../components/ProtectedLayout';
import { NotFoundState, RouteErrorState } from '../components/States';
import { HomePage } from '../pages/HomePage';
import { AboutPage } from '../pages/AboutPage';
import { SharePage } from '../pages/SharePage';
import { DashboardPage } from '../pages/DashboardPage';
import { AnalyticsPage } from '../pages/AnalyticsPage';
import { OrganizationsPage } from '../pages/OrganizationsPage';
import { ChannelsPage } from '../pages/ChannelsPage';
import { MediaPage } from '../pages/MediaPage';
import { CampaignsPage } from '../pages/CampaignsPage';
import { CampaignDetailPage } from '../pages/CampaignDetailPage';
import { SettingsPage } from '../pages/SettingsPage';
import { SetsContentPage } from '../pages/SetsContentPage';
import { AutopostSettingsPage } from '../pages/AutopostSettingsPage';
import { BillingPage } from '../pages/BillingPage';
import { WebhooksSettingsPage } from '../pages/WebhooksSettingsPage';
import { StorageAuditPage } from '../pages/StorageAuditPage';
import { StorageSettingsPage } from '../pages/StorageSettingsPage';
import { StorageProvidersPage } from '../pages/StorageProvidersPage';
import { CommsSettingsPage } from '../pages/CommsSettingsPage';
import { VpnSettingsPage } from '../pages/VpnSettingsPage';
import { ContentPackSettingsPage } from '../pages/ContentPackSettingsPage';
import { AiModelDefaultsPage } from '../pages/AiModelDefaultsPage';
import { MediaDefaultsPage } from '../pages/MediaDefaultsPage';
import { SignaturesPage } from '../pages/SignaturesPage';
import { AiMediaSettingsPage } from '../pages/AiMediaSettingsPage';
import { ApprovedAppsPage } from '../pages/ApprovedAppsPage';
import { DataExportPage } from '../pages/DataExportPage';
import { StockBrowserPage } from '../pages/StockBrowserPage';
import { RepliesPage } from '../pages/RepliesPage';
import { StudioCatalogPage } from '../pages/StudioCatalogPage';
import { TumblrCallbackPage } from '../pages/TumblrCallbackPage';
import { OAuth2CallbackPage } from '../pages/OAuth2CallbackPage';
import { MastodonCallbackPage } from '../pages/MastodonCallbackPage';
import { G2CallbackPage } from '../pages/G2CallbackPage';
import { FacebookCallbackPage } from '../pages/FacebookCallbackPage';
import { CommentsPage } from '../pages/CommentsPage';
import { BroadcastSettingsPage } from '../pages/BroadcastSettingsPage';
import { DevelopersHubPage } from '../pages/DevelopersHubPage';
import { DesignerDetailPage } from '../pages/DesignerDetailPage';
import { DesignerListPage } from '../pages/DesignerListPage';
import { AiSettingsPage } from '../pages/AiSettingsPage';
import { BrandsPage } from '../pages/BrandsPage';
import { BrandDetailPage } from '../pages/BrandDetailPage';
import { PromptTemplatesPage } from '../pages/PromptTemplatesPage';
import { PromptLibraryPage } from '../pages/PromptLibraryPage';
import { ShortlinksSettingsPage } from '../pages/ShortlinksSettingsPage';
import { NotificationsPage } from '../pages/NotificationsPage';
import { NotificationPreferencesPage } from '../pages/NotificationPreferencesPage';
import { PostsPage } from '../pages/PostsPage';
import { PostDetailPage } from '../pages/PostDetailPage';
import { LoginPage } from '../pages/auth/LoginPage';
import { RegisterPage } from '../pages/auth/RegisterPage';
import {
  ActivateCodePage,
  ActivatePage,
  ForgotPage,
  ForgotReturnPage,
  LoginRequiredPage,
} from '../pages/auth/AuthAuxiliaryPages';

/** Alias detail dari /settings/ai/brands/:id ke satu implementasi /brands/:id. */
export function BrandSettingsAlias() {
  const { id } = useParams();
  return <Navigate to={`/brands/${encodeURIComponent(id ?? '')}`} replace />;
}

/** Konfigurasi route murni (tanpa createBrowserRouter) agar dapat diuji di luar DOM. */
export const routeObjects: RouteObject[] = [
  {
    path: '/',
    element: <AppShell />,
    errorElement: <RouteErrorState />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'tentang', element: <AboutPage /> },
      { path: 'share/analytics/:token', element: <SharePage kind="analytics" /> },
      { path: 'share/campaign/:token', element: <SharePage kind="campaign" /> },
      { path: 'share/design/:token', element: <SharePage kind="design" /> },
      { path: 'auth', element: <RegisterPage /> },
      { path: 'auth/login', element: <LoginPage /> },
      { path: 'auth/forgot', element: <ForgotPage /> },
      { path: 'auth/forgot/:token', element: <ForgotReturnPage /> },
      { path: 'auth/activate', element: <ActivatePage /> },
      { path: 'auth/activate/:code', element: <ActivateCodePage /> },
      { path: 'auth/login-required', element: <LoginRequiredPage /> },
      { path: '*', element: <NotFoundState /> },
    ],
  },
  {
    path: '/',
    element: <ProtectedLayout />,
    errorElement: <RouteErrorState />,
    children: [
      { path: 'dashboard', element: <DashboardPage /> },
      { path: 'analytics', element: <AnalyticsPage /> },
      { path: 'posts', element: <PostsPage /> },
      { path: 'posts/post/:id', element: <PostDetailPage /> },
      { path: 'media', element: <MediaPage /> },
      { path: 'media/designer', element: <DesignerListPage /> },
      { path: 'media/designer/view', element: <DesignerDetailPage /> },
      { path: 'media/stock', element: <StockBrowserPage /> },
      { path: 'media/ai-designer', element: <StudioCatalogPage /> },
      { path: 'campaigns', element: <CampaignsPage /> },
      { path: 'campaigns/:id', element: <CampaignDetailPage /> },
      { path: 'comments', element: <CommentsPage /> },
      { path: 'replies', element: <RepliesPage /> },
      { path: 'notifications', element: <NotificationsPage /> },
      { path: 'notifications/preferences', element: <NotificationPreferencesPage /> },
      { path: 'billing', element: <BillingPage /> },
      { path: 'settings', element: <SettingsPage initialTab="profile" /> },
      { path: 'settings/team', element: <SettingsPage initialTab="team" /> },
      { path: 'settings/subscription', element: <SettingsPage initialTab="subscription" /> },
      { path: 'settings/content/sets', element: <SetsContentPage /> },
      { path: 'settings/ai', element: <AiSettingsPage /> },
      { path: 'settings/ai/llm-providers', element: <AiSettingsPage /> },
      { path: 'settings/ai/prompt-templates', element: <PromptTemplatesPage /> },
      { path: 'settings/ai/prompt-library', element: <PromptLibraryPage /> },
      { path: 'brands', element: <BrandsPage /> },
      { path: 'brands/:id', element: <BrandDetailPage /> },
      { path: 'settings/shortlinks', element: <ShortlinksSettingsPage /> },
      { path: 'settings/autopost', element: <AutopostSettingsPage /> },
      { path: 'settings/webhooks', element: <WebhooksSettingsPage /> },
      { path: 'settings/storage', element: <StorageSettingsPage /> },
      { path: 'settings/storage/providers', element: <StorageProvidersPage /> },
      { path: 'settings/comms', element: <CommsSettingsPage /> },
      { path: 'settings/vpn', element: <VpnSettingsPage /> },
      { path: 'settings/content/content-packs', element: <ContentPackSettingsPage /> },
      { path: 'settings/ai/model-defaults', element: <AiModelDefaultsPage /> },
      { path: 'settings/content/media-defaults', element: <MediaDefaultsPage /> },
      { path: 'settings/content/signatures', element: <SignaturesPage /> },
      { path: 'settings/content/ai-media', element: <AiMediaSettingsPage /> },
      { path: 'settings/approved-apps', element: <ApprovedAppsPage /> },
      { path: 'settings/data', element: <DataExportPage /> },
      { path: 'settings/storage/audit', element: <StorageAuditPage /> },
      { path: 'settings/broadcast', element: <BroadcastSettingsPage /> },
      { path: 'settings/developers', element: <DevelopersHubPage /> },
      { path: 'settings/channels', element: <ChannelsPage /> },
      // Callback OAuth2 host-tetap (route-map legacy /integrations/social/:provider, path persis).
      { path: 'integrations/social/tumblr', element: <TumblrCallbackPage /> },
      { path: 'integrations/social/kick', element: <OAuth2CallbackPage providerId="kick" /> },
      { path: 'integrations/social/reddit', element: <OAuth2CallbackPage providerId="reddit" /> },
      { path: 'integrations/social/slack', element: <OAuth2CallbackPage providerId="slack" /> },
      // Callback G2a Mastodon-API: empat path exact per identifier (tanpa wildcard :identifier).
      { path: 'integrations/social/mastodon', element: <MastodonCallbackPage identifier="mastodon" /> },
      { path: 'integrations/social/akkoma', element: <MastodonCallbackPage identifier="akkoma" /> },
      { path: 'integrations/social/friendica', element: <MastodonCallbackPage identifier="friendica" /> },
      { path: 'integrations/social/gotosocial', element: <MastodonCallbackPage identifier="gotosocial" /> },
      // Callback G2b Misskey-API (MiAuth ?session=): dua path exact, tanpa wildcard.
      { path: 'integrations/social/misskey', element: <G2CallbackPage family="misskey" identifier="misskey" /> },
      { path: 'integrations/social/sharkey', element: <G2CallbackPage family="misskey" identifier="sharkey" /> },
      // Callback OAuth2 dua-langkah Facebook (pemilihan Page setelah callback).
      { path: 'integrations/social/facebook', element: <FacebookCallbackPage /> },
      { path: 'organizations', element: <OrganizationsPage /> },

      // Alias legacy yang terbukti ekuivalen (tanpa fetch/mutasi, replace).
      { path: 'files', element: <Navigate to="/media" replace /> },
      { path: 'files/*', element: <Navigate to="/media" replace /> },
      { path: 'posts/post', element: <Navigate to="/posts" replace /> },
      { path: 'user/me', element: <Navigate to="/settings" replace /> },
      { path: 'user/me/profile', element: <Navigate to="/settings" replace /> },
      { path: 'user/me/notifications', element: <Navigate to="/notifications/preferences" replace /> },
      { path: 'settings/ai/brands', element: <Navigate to="/brands" replace /> },
      { path: 'settings/ai/brands/:id', element: <BrandSettingsAlias /> },
      // Alias legacy stock browser (route-map 6 jenis) → panel tab terpusat.
      { path: 'media/stock-photos', element: <Navigate to="/media/stock" replace /> },
      { path: 'media/stock-videos', element: <Navigate to="/media/stock?tab=videos" replace /> },
      { path: 'media/stock-vectors', element: <Navigate to="/media/stock?tab=vectors" replace /> },
      { path: 'media/stock-stickers', element: <Navigate to="/media/stock?tab=stickers" replace /> },
      { path: 'media/stock-icons', element: <Navigate to="/media/stock?tab=icons" replace /> },
      { path: 'media/stock-audio', element: <Navigate to="/media/stock?tab=audio" replace /> },
    ],
  },
];
