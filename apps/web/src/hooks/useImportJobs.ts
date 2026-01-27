import { useState, useCallback } from 'react';
import type { ImportJob, ListJobsResponse } from '../types/import';
import { api } from '../services/api';

interface ListJobsParams {
  page?: number;
  limit?: number;
  handlerType?: string;
  status?: string;
}

interface UseImportJobsResult {
  jobs: ImportJob[];
  total: number;
  page: number;
  limit: number;
  isLoading: boolean;
  error: string | null;
  fetchJobs: (params?: ListJobsParams) => Promise<void>;
}

export function useImportJobs(): UseImportJobsResult {
  const [jobs, setJobs] = useState<ImportJob[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchJobs = useCallback(async (params: ListJobsParams = {}) => {
    setIsLoading(true);
    setError(null);
    try {
      const searchParams = new URLSearchParams();
      if (params.page) searchParams.set('page', String(params.page));
      if (params.limit) searchParams.set('limit', String(params.limit));
      if (params.handlerType)
        searchParams.set('handlerType', params.handlerType);
      if (params.status) searchParams.set('status', params.status);

      const queryString = searchParams.toString();
      const url = `/imports/jobs${queryString ? `?${queryString}` : ''}`;

      const response = await api.get<ListJobsResponse>(url);
      setJobs(response.jobs);
      setTotal(response.total);
      setPage(response.page);
      setLimit(response.limit);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to fetch jobs';
      setError(message);
      setJobs([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return {
    jobs,
    total,
    page,
    limit,
    isLoading,
    error,
    fetchJobs,
  };
}

interface UseImportJobResult {
  job: ImportJob | null;
  isLoading: boolean;
  error: string | null;
  fetchJob: (id: string) => Promise<void>;
}

export function useImportJob(): UseImportJobResult {
  const [job, setJob] = useState<ImportJob | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchJob = useCallback(async (id: string) => {
    if (!id) {
      setJob(null);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const response = await api.get<ImportJob>(`/imports/jobs/${id}`);
      setJob(response);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to fetch job details';
      setError(message);
      setJob(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return {
    job,
    isLoading,
    error,
    fetchJob,
  };
}

interface UseCreateImportJobResult {
  createJob: (data: {
    handlerType: string;
    config?: Record<string, unknown>;
  }) => Promise<ImportJob | null>;
  isCreating: boolean;
  error: string | null;
}

export function useCreateImportJob(): UseCreateImportJobResult {
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const createJob = useCallback(
    async (data: {
      handlerType: string;
      config?: Record<string, unknown>;
    }): Promise<ImportJob | null> => {
      setIsCreating(true);
      setError(null);
      try {
        const response = await api.post<ImportJob>('/imports/jobs', data);
        return response;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to create job';
        setError(message);
        return null;
      } finally {
        setIsCreating(false);
      }
    },
    [],
  );

  return {
    createJob,
    isCreating,
    error,
  };
}

interface UseRetryImportJobResult {
  retryJob: (id: string) => Promise<ImportJob | null>;
  isRetrying: boolean;
  error: string | null;
}

export function useRetryImportJob(): UseRetryImportJobResult {
  const [isRetrying, setIsRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const retryJob = useCallback(async (id: string): Promise<ImportJob | null> => {
    setIsRetrying(true);
    setError(null);
    try {
      const response = await api.post<ImportJob>(`/imports/jobs/${id}/retry`);
      return response;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to retry job';
      setError(message);
      return null;
    } finally {
      setIsRetrying(false);
    }
  }, []);

  return {
    retryJob,
    isRetrying,
    error,
  };
}

interface UseCancelImportJobResult {
  cancelJob: (id: string) => Promise<boolean>;
  isCancelling: boolean;
  error: string | null;
}

export function useCancelImportJob(): UseCancelImportJobResult {
  const [isCancelling, setIsCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cancelJob = useCallback(async (id: string): Promise<boolean> => {
    setIsCancelling(true);
    setError(null);
    try {
      await api.delete(`/imports/jobs/${id}`);
      return true;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to cancel job';
      setError(message);
      return false;
    } finally {
      setIsCancelling(false);
    }
  }, []);

  return {
    cancelJob,
    isCancelling,
    error,
  };
}
