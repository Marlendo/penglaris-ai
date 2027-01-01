import { createBrowserRouter } from 'react-router';
import { AppShell } from '../components/AppShell';
import { NotFoundState, RouteErrorState } from '../components/States';
import { AboutPage } from '../pages/AboutPage';
import { HomePage } from '../pages/HomePage';

export const routes = [
  {
    path: '/',
    element: <AppShell />,
    errorElement: <RouteErrorState />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'tentang', element: <AboutPage /> },
      { path: '*', element: <NotFoundState /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
