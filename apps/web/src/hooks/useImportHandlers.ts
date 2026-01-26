import { useState, useCallback } from 'react';
import type { ImportHandler, ImportHandlerDetail } from '../types/import';
import { api } from '../services/api';

interface UseImportHandlersResult {
  handlers: ImportHandler[];
  isLoading: boolean;
  error: string | null;
  fetchHandlers: () => Promise<void>;
}

export function useImportHandlers(): UseImportHandlersResult {
  const [handlers, setHandlers] = useState<ImportHandler[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchHandlers = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await api.get<{ handlers: ImportHandler[] }>(
        '/imports/handlers',
      );
      setHandlers(response.handlers);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to fetch handlers';
      setError(message);
      setHandlers([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return {
    handlers,
    isLoading,
    error,
    fetchHandlers,
  };
}

interface UseImportHandlerResult {
  handler: ImportHandlerDetail | null;
  isLoading: boolean;
  error: string | null;
  fetchHandler: (type: string) => Promise<void>;
}

export function useImportHandler(): UseImportHandlerResult {
  const [handler, setHandler] = useState<ImportHandlerDetail | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchHandler = useCallback(async (type: string) => {
    if (!type) {
      setHandler(null);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const response = await api.get<ImportHandlerDetail>(
        `/imports/handlers/${type}`,
      );
      setHandler(response);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to fetch handler details';
      setError(message);
      setHandler(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return {
    handler,
    isLoading,
    error,
    fetchHandler,
  };
}
