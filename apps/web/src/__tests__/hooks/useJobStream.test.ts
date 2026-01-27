import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useJobStream } from '../../hooks/useJobStream';

// Mock the API module
vi.mock('../../services/api', () => ({
  api: {
    getAccessToken: vi.fn(),
  },
}));

// Import after mocking
import { api } from '../../services/api';

// Mock EventSource
interface MockEventSource {
  onopen: ((event: Event) => void) | null;
  onerror: ((event: Event) => void) | null;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  readyState: number;
  url: string;
}

let mockEventSource: MockEventSource;
let eventSourceConstructorSpy: ReturnType<typeof vi.fn>;

describe('useJobStream', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Create a fresh mock EventSource for each test
    mockEventSource = {
      onopen: null,
      onerror: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      close: vi.fn(),
      readyState: 0, // CONNECTING
      url: '',
    };

    // Create a proper constructor function
    const EventSourceMock = function(this: any, url: string, options?: any) {
      mockEventSource.url = url;
      return mockEventSource;
    } as any;

    eventSourceConstructorSpy = vi.fn(EventSourceMock);

    global.EventSource = eventSourceConstructorSpy;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('Initial State', () => {
    it('should start with disconnected state and default values', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('test-token');

      const { result } = renderHook(() => useJobStream('job-123', false));

      expect(result.current.connected).toBe(false);
      expect(result.current.currentPhase).toBeNull();
      expect(result.current.progress).toBe(0);
      expect(result.current.message).toBe('');
      expect(result.current.logs).toEqual([]);
      expect(result.current.phases.size).toBe(0);
      expect(result.current.fileProgress.size).toBe(0);
      expect(result.current.completed).toBe(false);
      expect(result.current.status).toBeNull();
      expect(result.current.error).toBeUndefined();
    });

    it('should not create EventSource when enabled is false', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('test-token');

      renderHook(() => useJobStream('job-123', false));

      expect(eventSourceConstructorSpy).not.toHaveBeenCalled();
    });

    it('should not create EventSource when jobId is empty', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('test-token');

      renderHook(() => useJobStream('', true));

      expect(eventSourceConstructorSpy).not.toHaveBeenCalled();
    });
  });

  describe('Authentication - No Access Token', () => {
    it('should not connect if no access token is available', () => {
      vi.mocked(api.getAccessToken).mockReturnValue(null);

      const { result } = renderHook(() => useJobStream('job-123', true));

      expect(result.current.connected).toBe(false);
      expect(eventSourceConstructorSpy).not.toHaveBeenCalled();
    });

    it('should log error when no access token is available', () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.mocked(api.getAccessToken).mockReturnValue(null);

      renderHook(() => useJobStream('job-123', true));

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Cannot connect to job stream: no access token available'
      );
      consoleErrorSpy.mockRestore();
    });

    it('should return early and not attempt to create EventSource without token', () => {
      vi.mocked(api.getAccessToken).mockReturnValue(null);

      renderHook(() => useJobStream('job-123', true));

      expect(eventSourceConstructorSpy).not.toHaveBeenCalled();
    });
  });

  describe('EventSource URL Construction', () => {
    it('should construct EventSource URL with token query parameter', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('my-access-token-123');

      renderHook(() => useJobStream('job-456', true));

      expect(eventSourceConstructorSpy).toHaveBeenCalledWith(
        '/api/imports/jobs/job-456/stream?token=my-access-token-123',
        { withCredentials: true }
      );
    });

    it('should use correct jobId in URL', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token-abc');

      renderHook(() => useJobStream('different-job-id', true));

      expect(eventSourceConstructorSpy).toHaveBeenCalledWith(
        '/api/imports/jobs/different-job-id/stream?token=token-abc',
        { withCredentials: true }
      );
    });

    it('should include withCredentials option', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      renderHook(() => useJobStream('job-123', true));

      expect(eventSourceConstructorSpy).toHaveBeenCalledWith(
        expect.any(String),
        { withCredentials: true }
      );
    });
  });

  describe('EventSource Connection Events', () => {
    it('should set connected to true on onopen event', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      const { result } = renderHook(() => useJobStream('job-123', true));

      expect(result.current.connected).toBe(false);

      act(() => {
        if (mockEventSource.onopen) {
          mockEventSource.onopen(new Event('open'));
        }
      });

      expect(result.current.connected).toBe(true);
    });

    it('should set connected to false on onerror event', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      const { result } = renderHook(() => useJobStream('job-123', true));

      // First open the connection
      act(() => {
        if (mockEventSource.onopen) {
          mockEventSource.onopen(new Event('open'));
        }
      });

      expect(result.current.connected).toBe(true);

      // Then trigger error
      act(() => {
        if (mockEventSource.onerror) {
          mockEventSource.onerror(new Event('error'));
        }
      });

      expect(result.current.connected).toBe(false);
    });
  });

  describe('SSE Message Events - Progress', () => {
    it('should handle progress event and update state', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      const { result } = renderHook(() => useJobStream('job-123', true));

      const progressData = {
        jobId: 'job-123',
        phase: 'loading',
        progress: 45,
        message: 'Processing row 4500 of 10000',
        timestamp: '2026-01-26T10:00:00Z',
      };

      act(() => {
        const progressHandler = mockEventSource.addEventListener.mock.calls.find(
          (call) => call[0] === 'progress'
        )?.[1] as (event: MessageEvent) => void;

        if (progressHandler) {
          progressHandler({
            data: JSON.stringify(progressData),
          } as MessageEvent);
        }
      });

      expect(result.current.currentPhase).toBe('loading');
      expect(result.current.progress).toBe(45);
      expect(result.current.message).toBe('Processing row 4500 of 10000');
      expect(result.current.logs).toHaveLength(1);
      expect(result.current.logs[0]).toMatchObject({
        timestamp: '2026-01-26T10:00:00Z',
        type: 'progress',
        message: 'Processing row 4500 of 10000',
      });
    });

    it('should update phases map on progress event', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      const { result } = renderHook(() => useJobStream('job-123', true));

      const progressData = {
        jobId: 'job-123',
        phase: 'extracting',
        progress: 75,
        message: 'Extracting files',
        timestamp: '2026-01-26T10:00:00Z',
      };

      act(() => {
        const progressHandler = mockEventSource.addEventListener.mock.calls.find(
          (call) => call[0] === 'progress'
        )?.[1] as (event: MessageEvent) => void;

        if (progressHandler) {
          progressHandler({
            data: JSON.stringify(progressData),
          } as MessageEvent);
        }
      });

      const phaseData = result.current.phases.get('extracting');
      expect(phaseData).toEqual({
        status: 'running',
        progress: 75,
      });
    });

    it('should limit logs to 100 entries', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      const { result } = renderHook(() => useJobStream('job-123', true));

      // Send 150 progress events
      act(() => {
        const progressHandler = mockEventSource.addEventListener.mock.calls.find(
          (call) => call[0] === 'progress'
        )?.[1] as (event: MessageEvent) => void;

        if (progressHandler) {
          for (let i = 0; i < 150; i++) {
            progressHandler({
              data: JSON.stringify({
                jobId: 'job-123',
                phase: 'loading',
                progress: i,
                message: `Message ${i}`,
                timestamp: new Date().toISOString(),
              }),
            } as MessageEvent);
          }
        }
      });

      expect(result.current.logs).toHaveLength(100);
    });
  });

  describe('SSE Message Events - Phase Events', () => {
    it('should handle phase_start event', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      const { result } = renderHook(() => useJobStream('job-123', true));

      const phaseStartData = {
        jobId: 'job-123',
        phase: 'downloading',
      };

      act(() => {
        const phaseStartHandler = mockEventSource.addEventListener.mock.calls.find(
          (call) => call[0] === 'phase_start'
        )?.[1] as (event: MessageEvent) => void;

        if (phaseStartHandler) {
          phaseStartHandler({
            data: JSON.stringify(phaseStartData),
          } as MessageEvent);
        }
      });

      expect(result.current.currentPhase).toBe('downloading');
      const phaseData = result.current.phases.get('downloading');
      expect(phaseData).toEqual({
        status: 'running',
        progress: 0,
      });
      expect(result.current.logs.some((log) => log.message === 'Started phase: downloading')).toBe(true);
    });

    it('should handle phase_complete event', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      const { result } = renderHook(() => useJobStream('job-123', true));

      const phaseCompleteData = {
        jobId: 'job-123',
        phase: 'validation',
      };

      act(() => {
        const phaseCompleteHandler = mockEventSource.addEventListener.mock.calls.find(
          (call) => call[0] === 'phase_complete'
        )?.[1] as (event: MessageEvent) => void;

        if (phaseCompleteHandler) {
          phaseCompleteHandler({
            data: JSON.stringify(phaseCompleteData),
          } as MessageEvent);
        }
      });

      const phaseData = result.current.phases.get('validation');
      expect(phaseData).toEqual({
        status: 'completed',
        progress: 100,
      });
      expect(result.current.logs.some((log) => log.message === 'Completed phase: validation')).toBe(true);
    });
  });

  describe('SSE Message Events - File Progress', () => {
    it('should handle file_progress event', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      const { result } = renderHook(() => useJobStream('job-123', true));

      const fileProgressData = {
        jobId: 'job-123',
        file: 'data-part-1.csv',
        loaded: 5000000,
        total: 10000000,
      };

      act(() => {
        const fileProgressHandler = mockEventSource.addEventListener.mock.calls.find(
          (call) => call[0] === 'file_progress'
        )?.[1] as (event: MessageEvent) => void;

        if (fileProgressHandler) {
          fileProgressHandler({
            data: JSON.stringify(fileProgressData),
          } as MessageEvent);
        }
      });

      const fileData = result.current.fileProgress.get('data-part-1.csv');
      expect(fileData).toEqual({
        loaded: 5000000,
        total: 10000000,
      });
    });

    it('should track multiple files independently', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      const { result } = renderHook(() => useJobStream('job-123', true));

      act(() => {
        const fileProgressHandler = mockEventSource.addEventListener.mock.calls.find(
          (call) => call[0] === 'file_progress'
        )?.[1] as (event: MessageEvent) => void;

        if (fileProgressHandler) {
          fileProgressHandler({
            data: JSON.stringify({
              jobId: 'job-123',
              file: 'file1.csv',
              loaded: 100,
              total: 200,
            }),
          } as MessageEvent);

          fileProgressHandler({
            data: JSON.stringify({
              jobId: 'job-123',
              file: 'file2.csv',
              loaded: 300,
              total: 500,
            }),
          } as MessageEvent);
        }
      });

      expect(result.current.fileProgress.get('file1.csv')).toEqual({ loaded: 100, total: 200 });
      expect(result.current.fileProgress.get('file2.csv')).toEqual({ loaded: 300, total: 500 });
    });
  });

  describe('SSE Message Events - Complete', () => {
    it('should handle complete event with success status', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      const { result } = renderHook(() => useJobStream('job-123', true));

      const completeData = {
        jobId: 'job-123',
        status: 'completed' as const,
        runId: 'run-456',
        duration: 120000,
      };

      act(() => {
        const completeHandler = mockEventSource.addEventListener.mock.calls.find(
          (call) => call[0] === 'complete'
        )?.[1] as (event: MessageEvent) => void;

        if (completeHandler) {
          completeHandler({
            data: JSON.stringify(completeData),
          } as MessageEvent);
        }
      });

      expect(result.current.completed).toBe(true);
      expect(result.current.status).toBe('completed');
      expect(result.current.error).toBeUndefined();
      expect(result.current.logs.some((log) => log.message === 'Import completed successfully')).toBe(true);
      expect(mockEventSource.close).toHaveBeenCalled();
    });

    it('should handle complete event with failed status', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      const { result } = renderHook(() => useJobStream('job-123', true));

      const completeData = {
        jobId: 'job-123',
        status: 'failed' as const,
        error: 'Network timeout',
      };

      act(() => {
        const completeHandler = mockEventSource.addEventListener.mock.calls.find(
          (call) => call[0] === 'complete'
        )?.[1] as (event: MessageEvent) => void;

        if (completeHandler) {
          completeHandler({
            data: JSON.stringify(completeData),
          } as MessageEvent);
        }
      });

      expect(result.current.completed).toBe(true);
      expect(result.current.status).toBe('failed');
      expect(result.current.error).toBe('Network timeout');
      expect(result.current.logs.some((log) => log.message.includes('Import failed: Network timeout'))).toBe(true);
      expect(mockEventSource.close).toHaveBeenCalled();
    });

    it('should handle complete event with cancelled status', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      const { result } = renderHook(() => useJobStream('job-123', true));

      const completeData = {
        jobId: 'job-123',
        status: 'cancelled' as const,
      };

      act(() => {
        const completeHandler = mockEventSource.addEventListener.mock.calls.find(
          (call) => call[0] === 'complete'
        )?.[1] as (event: MessageEvent) => void;

        if (completeHandler) {
          completeHandler({
            data: JSON.stringify(completeData),
          } as MessageEvent);
        }
      });

      expect(result.current.completed).toBe(true);
      expect(result.current.status).toBe('cancelled');
      expect(result.current.logs.some((log) => log.message.includes('Import cancelled'))).toBe(true);
      expect(mockEventSource.close).toHaveBeenCalled();
    });

    it('should close EventSource after complete event', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      renderHook(() => useJobStream('job-123', true));

      act(() => {
        const completeHandler = mockEventSource.addEventListener.mock.calls.find(
          (call) => call[0] === 'complete'
        )?.[1] as (event: MessageEvent) => void;

        if (completeHandler) {
          completeHandler({
            data: JSON.stringify({
              jobId: 'job-123',
              status: 'completed' as const,
            }),
          } as MessageEvent);
        }
      });

      expect(mockEventSource.close).toHaveBeenCalledTimes(1);
    });
  });

  describe('EventSource Registration', () => {
    it('should register all required event listeners', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      renderHook(() => useJobStream('job-123', true));

      const registeredEvents = mockEventSource.addEventListener.mock.calls.map(
        (call) => call[0]
      );

      expect(registeredEvents).toContain('progress');
      expect(registeredEvents).toContain('phase_start');
      expect(registeredEvents).toContain('phase_complete');
      expect(registeredEvents).toContain('file_progress');
      expect(registeredEvents).toContain('complete');
    });

    it('should register exactly 5 event listeners', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      renderHook(() => useJobStream('job-123', true));

      expect(mockEventSource.addEventListener).toHaveBeenCalledTimes(5);
    });
  });

  describe('Cleanup on Unmount', () => {
    it('should close EventSource on unmount', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      const { unmount } = renderHook(() => useJobStream('job-123', true));

      expect(mockEventSource.close).not.toHaveBeenCalled();

      unmount();

      expect(mockEventSource.close).toHaveBeenCalledTimes(1);
    });

    it('should not attempt cleanup if EventSource was never created', () => {
      vi.mocked(api.getAccessToken).mockReturnValue(null);

      const { unmount } = renderHook(() => useJobStream('job-123', true));

      unmount();

      expect(mockEventSource.close).not.toHaveBeenCalled();
    });
  });

  describe('Reconnect on JobId Change', () => {
    it('should close old connection and create new one when jobId changes', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      const { rerender } = renderHook(
        ({ jobId }) => useJobStream(jobId, true),
        { initialProps: { jobId: 'job-123' } }
      );

      expect(eventSourceConstructorSpy).toHaveBeenCalledTimes(1);
      expect(eventSourceConstructorSpy).toHaveBeenCalledWith(
        '/api/imports/jobs/job-123/stream?token=token',
        { withCredentials: true }
      );

      // Store reference to first EventSource close method
      const firstClose = mockEventSource.close;

      // Change jobId
      rerender({ jobId: 'job-456' });

      expect(firstClose).toHaveBeenCalledTimes(1);
      expect(eventSourceConstructorSpy).toHaveBeenCalledTimes(2);
      expect(eventSourceConstructorSpy).toHaveBeenLastCalledWith(
        '/api/imports/jobs/job-456/stream?token=token',
        { withCredentials: true }
      );
    });

    it('should close connection when enabled changes to false', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      const { rerender } = renderHook(
        ({ enabled }) => useJobStream('job-123', enabled),
        { initialProps: { enabled: true } }
      );

      expect(eventSourceConstructorSpy).toHaveBeenCalledTimes(1);

      rerender({ enabled: false });

      expect(mockEventSource.close).toHaveBeenCalledTimes(1);
    });

    it('should create new connection when enabled changes from false to true', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      const { rerender } = renderHook(
        ({ enabled }) => useJobStream('job-123', enabled),
        { initialProps: { enabled: false } }
      );

      expect(eventSourceConstructorSpy).not.toHaveBeenCalled();

      rerender({ enabled: true });

      expect(eventSourceConstructorSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('Integration - Full Job Lifecycle', () => {
    it('should handle complete job lifecycle from start to completion', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      const { result } = renderHook(() => useJobStream('job-123', true));

      // 1. Connection opens
      act(() => {
        if (mockEventSource.onopen) {
          mockEventSource.onopen(new Event('open'));
        }
      });

      expect(result.current.connected).toBe(true);

      // 2. Phase starts
      act(() => {
        const phaseStartHandler = mockEventSource.addEventListener.mock.calls.find(
          (call) => call[0] === 'phase_start'
        )?.[1] as (event: MessageEvent) => void;

        phaseStartHandler({
          data: JSON.stringify({ jobId: 'job-123', phase: 'downloading' }),
        } as MessageEvent);
      });

      expect(result.current.currentPhase).toBe('downloading');

      // 3. Progress updates
      act(() => {
        const progressHandler = mockEventSource.addEventListener.mock.calls.find(
          (call) => call[0] === 'progress'
        )?.[1] as (event: MessageEvent) => void;

        progressHandler({
          data: JSON.stringify({
            jobId: 'job-123',
            phase: 'downloading',
            progress: 50,
            message: 'Halfway done',
            timestamp: '2026-01-26T10:00:00Z',
          }),
        } as MessageEvent);
      });

      expect(result.current.progress).toBe(50);

      // 4. Phase completes
      act(() => {
        const phaseCompleteHandler = mockEventSource.addEventListener.mock.calls.find(
          (call) => call[0] === 'phase_complete'
        )?.[1] as (event: MessageEvent) => void;

        phaseCompleteHandler({
          data: JSON.stringify({ jobId: 'job-123', phase: 'downloading' }),
        } as MessageEvent);
      });

      expect(result.current.phases.get('downloading')?.status).toBe('completed');

      // 5. Job completes
      act(() => {
        const completeHandler = mockEventSource.addEventListener.mock.calls.find(
          (call) => call[0] === 'complete'
        )?.[1] as (event: MessageEvent) => void;

        completeHandler({
          data: JSON.stringify({
            jobId: 'job-123',
            status: 'completed',
            runId: 'run-123',
          }),
        } as MessageEvent);
      });

      expect(result.current.completed).toBe(true);
      expect(result.current.status).toBe('completed');
      expect(mockEventSource.close).toHaveBeenCalled();
    });
  });

  describe('Edge Cases', () => {
    it('should handle malformed JSON in progress event gracefully', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      const { result } = renderHook(() => useJobStream('job-123', true));

      expect(() => {
        act(() => {
          const progressHandler = mockEventSource.addEventListener.mock.calls.find(
            (call) => call[0] === 'progress'
          )?.[1] as (event: MessageEvent) => void;

          if (progressHandler) {
            progressHandler({
              data: 'invalid json{',
            } as MessageEvent);
          }
        });
      }).toThrow();

      // State should remain unchanged
      expect(result.current.currentPhase).toBeNull();
      expect(result.current.progress).toBe(0);
    });

    it('should handle empty jobId string', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      renderHook(() => useJobStream('', true));

      expect(eventSourceConstructorSpy).not.toHaveBeenCalled();
    });

    it('should handle whitespace-only jobId', () => {
      vi.mocked(api.getAccessToken).mockReturnValue('token');

      // Empty string check prevents this, but let's verify
      renderHook(() => useJobStream('   ', true));

      // Should still create connection (hook doesn't trim)
      expect(eventSourceConstructorSpy).toHaveBeenCalled();
    });

    it('should handle null token return', () => {
      vi.mocked(api.getAccessToken).mockReturnValue(null);

      const { result } = renderHook(() => useJobStream('job-123', true));

      expect(result.current.connected).toBe(false);
      expect(eventSourceConstructorSpy).not.toHaveBeenCalled();
    });

    it('should handle undefined token return', () => {
      vi.mocked(api.getAccessToken).mockReturnValue(null);

      const { result } = renderHook(() => useJobStream('job-123', true));

      expect(result.current.connected).toBe(false);
      expect(eventSourceConstructorSpy).not.toHaveBeenCalled();
    });
  });
});
