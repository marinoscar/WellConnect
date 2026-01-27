import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useImportJobs } from '../../hooks/useImportJobs';
import type { ImportJob, ListJobsResponse } from '../../types/import';

// Mock the API module
vi.mock('../../services/api', () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
    delete: vi.fn(),
  },
}));

// Import after mocking
import { api } from '../../services/api';

// Mock data
const mockJob1: ImportJob = {
  id: 'job-1',
  handlerType: 'texas-rrc-pdq',
  status: 'completed',
  currentPhase: 'cleanup',
  currentFile: null,
  totalFiles: 5,
  processedFiles: 5,
  totalRows: '10000',
  processedRows: '10000',
  config: { year: 2024 },
  metadata: { source: 'RRC' },
  downloadPath: '/tmp/downloads/job-1',
  startedAt: '2026-01-25T10:00:00Z',
  completedAt: '2026-01-25T10:30:00Z',
  createdAt: '2026-01-25T09:55:00Z',
  updatedAt: '2026-01-25T10:30:00Z',
  createdById: 'user-1',
  runId: 'run-1',
  createdBy: {
    id: 'user-1',
    email: 'admin@example.com',
    name: 'Admin User',
  },
};

const mockJob2: ImportJob = {
  id: 'job-2',
  handlerType: 'texas-rrc-pdq',
  status: 'loading',
  currentPhase: 'loading',
  currentFile: 'data-part-3.csv',
  totalFiles: 10,
  processedFiles: 3,
  totalRows: '50000',
  processedRows: '15000',
  config: { year: 2025 },
  metadata: null,
  downloadPath: '/tmp/downloads/job-2',
  startedAt: '2026-01-25T11:00:00Z',
  completedAt: null,
  createdAt: '2026-01-25T10:55:00Z',
  updatedAt: '2026-01-25T11:15:00Z',
  createdById: 'user-1',
  runId: 'run-2',
  createdBy: {
    id: 'user-1',
    email: 'admin@example.com',
  },
};

const mockJob3: ImportJob = {
  id: 'job-3',
  handlerType: 'texas-rrc-pdq',
  status: 'failed',
  currentPhase: 'extracting',
  currentFile: 'archive.zip',
  totalFiles: 0,
  processedFiles: 0,
  totalRows: '0',
  processedRows: '0',
  config: null,
  metadata: { error: 'Download timeout' },
  downloadPath: null,
  startedAt: '2026-01-24T14:00:00Z',
  completedAt: '2026-01-24T14:05:00Z',
  createdAt: '2026-01-24T13:55:00Z',
  updatedAt: '2026-01-24T14:05:00Z',
  createdById: 'user-2',
  runId: 'run-3',
};

const mockJobsResponse: ListJobsResponse = {
  jobs: [mockJob1, mockJob2, mockJob3],
  total: 3,
  page: 1,
  limit: 10,
};

describe('useImportJobs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Initial State', () => {
    it('should start with empty jobs array, not undefined', () => {
      const { result } = renderHook(() => useImportJobs());

      expect(result.current.jobs).toEqual([]);
      expect(result.current.jobs).not.toBeUndefined();
      expect(Array.isArray(result.current.jobs)).toBe(true);
      expect(result.current.total).toBe(0);
      expect(result.current.page).toBe(1);
      expect(result.current.limit).toBe(10);
      expect(result.current.isLoading).toBe(false);
      expect(result.current.error).toBeNull();
    });

    it('should provide fetchJobs function', () => {
      const { result } = renderHook(() => useImportJobs());

      expect(typeof result.current.fetchJobs).toBe('function');
    });

    it('should initialize with correct default pagination', () => {
      const { result } = renderHook(() => useImportJobs());

      expect(result.current.page).toBe(1);
      expect(result.current.limit).toBe(10);
      expect(result.current.total).toBe(0);
    });
  });

  describe('Successful Fetch - Critical: Extract jobs from response.jobs', () => {
    it('should correctly extract jobs from response.jobs (not response.data)', async () => {
      vi.mocked(api.get).mockResolvedValue(mockJobsResponse);

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs();
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      // CRITICAL TEST: Verify we're reading from response.jobs
      expect(result.current.jobs).toEqual(mockJobsResponse.jobs);
      expect(result.current.jobs).not.toEqual((mockJobsResponse as any).data);
      expect(result.current.jobs.length).toBe(3);
    });

    it('should fetch jobs successfully with correct API endpoint', async () => {
      vi.mocked(api.get).mockResolvedValue(mockJobsResponse);

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs();
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(api.get).toHaveBeenCalledWith('/imports/jobs');
      expect(result.current.jobs).toEqual([mockJob1, mockJob2, mockJob3]);
      expect(result.current.error).toBeNull();
    });

    it('should update pagination state from response', async () => {
      const customResponse: ListJobsResponse = {
        jobs: [mockJob1],
        total: 25,
        page: 3,
        limit: 10,
      };
      vi.mocked(api.get).mockResolvedValue(customResponse);

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs({ page: 3 });
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.total).toBe(25);
      expect(result.current.page).toBe(3);
      expect(result.current.limit).toBe(10);
    });

    it('should set loading state during fetch', async () => {
      let resolveJobs: (value: ListJobsResponse) => void;
      const jobsPromise = new Promise<ListJobsResponse>((resolve) => {
        resolveJobs = resolve;
      });
      vi.mocked(api.get).mockReturnValue(jobsPromise);

      const { result } = renderHook(() => useImportJobs());

      expect(result.current.isLoading).toBe(false);

      act(() => {
        result.current.fetchJobs();
      });

      expect(result.current.isLoading).toBe(true);

      await act(async () => {
        resolveJobs!(mockJobsResponse);
        await jobsPromise;
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });
    });
  });

  describe('Parameter Passing', () => {
    it('should pass page parameter to API', async () => {
      vi.mocked(api.get).mockResolvedValue({
        jobs: [mockJob1],
        total: 10,
        page: 2,
        limit: 10,
      });

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs({ page: 2 });
      });

      expect(api.get).toHaveBeenCalledWith('/imports/jobs?page=2');
    });

    it('should pass limit parameter to API', async () => {
      vi.mocked(api.get).mockResolvedValue({
        jobs: [mockJob1, mockJob2],
        total: 10,
        page: 1,
        limit: 20,
      });

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs({ limit: 20 });
      });

      expect(api.get).toHaveBeenCalledWith('/imports/jobs?limit=20');
    });

    it('should pass status parameter to API', async () => {
      vi.mocked(api.get).mockResolvedValue({
        jobs: [mockJob1],
        total: 1,
        page: 1,
        limit: 10,
      });

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs({ status: 'completed' });
      });

      expect(api.get).toHaveBeenCalledWith('/imports/jobs?status=completed');
    });

    it('should pass handlerType parameter to API', async () => {
      vi.mocked(api.get).mockResolvedValue({
        jobs: [mockJob1, mockJob2],
        total: 2,
        page: 1,
        limit: 10,
      });

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs({ handlerType: 'texas-rrc-pdq' });
      });

      expect(api.get).toHaveBeenCalledWith(
        '/imports/jobs?handlerType=texas-rrc-pdq',
      );
    });

    it('should pass multiple parameters to API', async () => {
      vi.mocked(api.get).mockResolvedValue({
        jobs: [mockJob2],
        total: 5,
        page: 2,
        limit: 20,
      });

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs({
          page: 2,
          limit: 20,
          status: 'loading',
          handlerType: 'texas-rrc-pdq',
        });
      });

      expect(api.get).toHaveBeenCalledWith(
        '/imports/jobs?page=2&limit=20&handlerType=texas-rrc-pdq&status=loading',
      );
    });

    it('should omit undefined parameters from query string', async () => {
      vi.mocked(api.get).mockResolvedValue(mockJobsResponse);

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs({ page: 1, status: undefined });
      });

      expect(api.get).toHaveBeenCalledWith('/imports/jobs?page=1');
    });

    it('should handle empty parameters object', async () => {
      vi.mocked(api.get).mockResolvedValue(mockJobsResponse);

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs({});
      });

      expect(api.get).toHaveBeenCalledWith('/imports/jobs');
    });
  });

  describe('Error Handling', () => {
    it('should handle API errors and set jobs to empty array', async () => {
      const error = new Error('Failed to fetch jobs');
      vi.mocked(api.get).mockRejectedValue(error);

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs();
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.error).toBe('Failed to fetch jobs');
      expect(result.current.jobs).toEqual([]);
      expect(Array.isArray(result.current.jobs)).toBe(true);
    });

    it('should handle generic errors', async () => {
      vi.mocked(api.get).mockRejectedValue(new Error('Network error'));

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs();
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.error).toBe('Network error');
      expect(result.current.jobs).toEqual([]);
    });

    it('should handle non-Error objects', async () => {
      vi.mocked(api.get).mockRejectedValue('String error');

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs();
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      expect(result.current.error).toBe('Failed to fetch jobs');
      expect(result.current.jobs).toEqual([]);
    });

    it('should clear jobs on error even if previously populated', async () => {
      // First successful fetch
      vi.mocked(api.get).mockResolvedValueOnce(mockJobsResponse);

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs();
      });

      await waitFor(() => {
        expect(result.current.jobs.length).toBe(3);
      });

      // Second fetch fails
      vi.mocked(api.get).mockRejectedValue(new Error('Server error'));

      await act(async () => {
        await result.current.fetchJobs();
      });

      await waitFor(() => {
        expect(result.current.jobs).toEqual([]);
        expect(result.current.error).toBe('Server error');
      });
    });

    it('should clear error on successful fetch after error', async () => {
      // First fetch fails
      vi.mocked(api.get).mockRejectedValueOnce(
        new Error('Failed to fetch jobs'),
      );

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs();
      });

      await waitFor(() => {
        expect(result.current.error).toBe('Failed to fetch jobs');
      });

      // Second fetch succeeds
      vi.mocked(api.get).mockResolvedValue(mockJobsResponse);

      await act(async () => {
        await result.current.fetchJobs();
      });

      await waitFor(() => {
        expect(result.current.error).toBeNull();
        expect(result.current.jobs.length).toBe(3);
      });
    });

    it('should set loading to false after error', async () => {
      vi.mocked(api.get).mockRejectedValue(new Error('Failed to fetch'));

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs();
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });
    });
  });

  describe('Status Filtering', () => {
    it('should fetch only completed jobs', async () => {
      const completedResponse: ListJobsResponse = {
        jobs: [mockJob1],
        total: 1,
        page: 1,
        limit: 10,
      };
      vi.mocked(api.get).mockResolvedValue(completedResponse);

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs({ status: 'completed' });
      });

      expect(api.get).toHaveBeenCalledWith('/imports/jobs?status=completed');
      expect(result.current.jobs).toEqual([mockJob1]);
      expect(result.current.total).toBe(1);
    });

    it('should fetch only failed jobs', async () => {
      const failedResponse: ListJobsResponse = {
        jobs: [mockJob3],
        total: 1,
        page: 1,
        limit: 10,
      };
      vi.mocked(api.get).mockResolvedValue(failedResponse);

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs({ status: 'failed' });
      });

      expect(api.get).toHaveBeenCalledWith('/imports/jobs?status=failed');
      expect(result.current.jobs).toEqual([mockJob3]);
    });

    it('should combine status filter with other parameters', async () => {
      vi.mocked(api.get).mockResolvedValue({
        jobs: [mockJob2],
        total: 1,
        page: 2,
        limit: 5,
      });

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs({
          status: 'loading',
          handlerType: 'texas-rrc-pdq',
          page: 2,
          limit: 5,
        });
      });

      expect(api.get).toHaveBeenCalledWith(
        '/imports/jobs?page=2&limit=5&handlerType=texas-rrc-pdq&status=loading',
      );
    });
  });

  describe('Handler Type Filtering', () => {
    it('should filter by handler type', async () => {
      vi.mocked(api.get).mockResolvedValue(mockJobsResponse);

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs({ handlerType: 'texas-rrc-pdq' });
      });

      expect(api.get).toHaveBeenCalledWith(
        '/imports/jobs?handlerType=texas-rrc-pdq',
      );
    });

    it('should combine handler type with pagination', async () => {
      vi.mocked(api.get).mockResolvedValue({
        jobs: [mockJob1],
        total: 10,
        page: 3,
        limit: 5,
      });

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs({
          handlerType: 'texas-rrc-pdq',
          page: 3,
          limit: 5,
        });
      });

      expect(api.get).toHaveBeenCalledWith(
        '/imports/jobs?page=3&limit=5&handlerType=texas-rrc-pdq',
      );
    });
  });

  describe('Pagination State', () => {
    it('should update all pagination fields from response', async () => {
      const paginatedResponse: ListJobsResponse = {
        jobs: [mockJob2],
        total: 100,
        page: 5,
        limit: 20,
      };
      vi.mocked(api.get).mockResolvedValue(paginatedResponse);

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs({ page: 5, limit: 20 });
      });

      await waitFor(() => {
        expect(result.current.total).toBe(100);
        expect(result.current.page).toBe(5);
        expect(result.current.limit).toBe(20);
      });
    });

    it('should handle empty results with correct pagination', async () => {
      const emptyResponse: ListJobsResponse = {
        jobs: [],
        total: 0,
        page: 1,
        limit: 10,
      };
      vi.mocked(api.get).mockResolvedValue(emptyResponse);

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs();
      });

      await waitFor(() => {
        expect(result.current.jobs).toEqual([]);
        expect(result.current.total).toBe(0);
        expect(result.current.page).toBe(1);
        expect(result.current.limit).toBe(10);
      });
    });

    it('should handle last page with fewer results', async () => {
      const lastPageResponse: ListJobsResponse = {
        jobs: [mockJob1, mockJob2],
        total: 22,
        page: 3,
        limit: 10,
      };
      vi.mocked(api.get).mockResolvedValue(lastPageResponse);

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs({ page: 3 });
      });

      await waitFor(() => {
        expect(result.current.jobs.length).toBe(2);
        expect(result.current.total).toBe(22);
        expect(result.current.page).toBe(3);
      });
    });
  });

  describe('Loading States', () => {
    it('should track loading state during fetch', async () => {
      let resolveJobs: (value: ListJobsResponse) => void;
      const jobsPromise = new Promise<ListJobsResponse>((resolve) => {
        resolveJobs = resolve;
      });
      vi.mocked(api.get).mockReturnValue(jobsPromise);

      const { result } = renderHook(() => useImportJobs());

      expect(result.current.isLoading).toBe(false);

      act(() => {
        result.current.fetchJobs();
      });

      expect(result.current.isLoading).toBe(true);

      await act(async () => {
        resolveJobs!(mockJobsResponse);
        await jobsPromise;
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });
    });

    it('should set loading to false after successful fetch', async () => {
      vi.mocked(api.get).mockResolvedValue(mockJobsResponse);

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs();
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });
    });

    it('should set loading to false after fetch error', async () => {
      vi.mocked(api.get).mockRejectedValue(new Error('Failed'));

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs();
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });
    });
  });

  describe('Callback Stability', () => {
    it('should maintain stable fetchJobs callback reference', () => {
      const { result, rerender } = renderHook(() => useImportJobs());

      const firstFetchJobs = result.current.fetchJobs;

      rerender();

      expect(result.current.fetchJobs).toBe(firstFetchJobs);
    });
  });

  describe('Edge Cases', () => {
    it('should handle response with empty jobs array', async () => {
      const emptyResponse: ListJobsResponse = {
        jobs: [],
        total: 0,
        page: 1,
        limit: 10,
      };
      vi.mocked(api.get).mockResolvedValue(emptyResponse);

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs();
      });

      await waitFor(() => {
        expect(result.current.jobs).toEqual([]);
        expect(result.current.total).toBe(0);
      });
    });

    it('should handle multiple consecutive fetches', async () => {
      vi.mocked(api.get)
        .mockResolvedValueOnce(mockJobsResponse)
        .mockResolvedValueOnce({
          jobs: [mockJob1],
          total: 1,
          page: 1,
          limit: 10,
        });

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs();
      });

      expect(result.current.jobs.length).toBe(3);

      await act(async () => {
        await result.current.fetchJobs({ status: 'completed' });
      });

      await waitFor(() => {
        expect(result.current.jobs.length).toBe(1);
      });
    });

    it('should handle large page numbers', async () => {
      const largePageResponse: ListJobsResponse = {
        jobs: [mockJob3],
        total: 1000,
        page: 100,
        limit: 10,
      };
      vi.mocked(api.get).mockResolvedValue(largePageResponse);

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs({ page: 100 });
      });

      await waitFor(() => {
        expect(result.current.page).toBe(100);
        expect(result.current.total).toBe(1000);
      });
    });

    it('should handle custom limit sizes', async () => {
      const customLimitResponse: ListJobsResponse = {
        jobs: [mockJob1, mockJob2, mockJob3],
        total: 3,
        page: 1,
        limit: 50,
      };
      vi.mocked(api.get).mockResolvedValue(customLimitResponse);

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs({ limit: 50 });
      });

      await waitFor(() => {
        expect(result.current.limit).toBe(50);
      });
    });

    it('should handle jobs with null optional fields', async () => {
      const jobWithNulls: ImportJob = {
        id: 'job-null',
        handlerType: 'test-handler',
        status: 'pending',
        currentPhase: null,
        currentFile: null,
        totalFiles: 0,
        processedFiles: 0,
        totalRows: '0',
        processedRows: '0',
        config: null,
        metadata: null,
        downloadPath: null,
        startedAt: null,
        completedAt: null,
        createdAt: '2026-01-25T12:00:00Z',
        updatedAt: '2026-01-25T12:00:00Z',
        createdById: 'user-1',
        runId: null,
        createdBy: null,
      };

      const responseWithNulls: ListJobsResponse = {
        jobs: [jobWithNulls],
        total: 1,
        page: 1,
        limit: 10,
      };
      vi.mocked(api.get).mockResolvedValue(responseWithNulls);

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs();
      });

      await waitFor(() => {
        expect(result.current.jobs[0]).toEqual(jobWithNulls);
      });
    });
  });

  describe('Regression Test: response.jobs vs response.data', () => {
    it('should NOT attempt to read from response.data', async () => {
      // Simulate a malformed response that has 'data' instead of 'jobs'
      const malformedResponse = {
        data: [mockJob1], // Wrong property name
        total: 1,
        page: 1,
        limit: 10,
      } as any;

      vi.mocked(api.get).mockResolvedValue(malformedResponse);

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs();
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      // Should get undefined or empty, not the data from 'data' property
      expect(result.current.jobs).not.toEqual([mockJob1]);
    });

    it('should correctly read jobs property from proper response structure', async () => {
      const properResponse: ListJobsResponse = {
        jobs: [mockJob1, mockJob2], // Correct property name
        total: 2,
        page: 1,
        limit: 10,
      };

      vi.mocked(api.get).mockResolvedValue(properResponse);

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs();
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      // Should correctly read from 'jobs' property
      expect(result.current.jobs).toEqual([mockJob1, mockJob2]);
      expect(result.current.jobs).toEqual(properResponse.jobs);
    });

    it('should verify response structure has jobs property', async () => {
      vi.mocked(api.get).mockResolvedValue(mockJobsResponse);

      const { result } = renderHook(() => useImportJobs());

      await act(async () => {
        await result.current.fetchJobs();
      });

      await waitFor(() => {
        expect(result.current.isLoading).toBe(false);
      });

      // Verify the mock response has the 'jobs' property
      expect(mockJobsResponse).toHaveProperty('jobs');
      expect(mockJobsResponse).not.toHaveProperty('data');

      // Verify we're using it correctly
      expect(result.current.jobs).toEqual(mockJobsResponse.jobs);
    });
  });
});
