import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App';
import { UpdateNotice } from './lib/appUpdate';
import './styles.css';

const queryClient = new QueryClient({ defaultOptions: {
  queries: { retry: false, staleTime: 30000, gcTime: 300000, refetchOnWindowFocus: true },
  mutations: { retry: false },
} });

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><QueryClientProvider client={queryClient}><App /><UpdateNotice /></QueryClientProvider></React.StrictMode>,
);
