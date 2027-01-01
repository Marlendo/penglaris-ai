import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { routeObjects } from './app/routes';
import { AuthProvider } from './auth/AuthProvider';
import './styles.css';

const router = createBrowserRouter(routeObjects);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  </StrictMode>,
);
