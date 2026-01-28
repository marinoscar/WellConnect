import { useState, useEffect } from 'react';
import { api } from '../services/api';
import { useAuth } from '../contexts/AuthContext';

interface ProgressEvent {
  jobId: string;
  phase: string;
  progress: number;
  message: string;
  timestamp: string;
  file?: string;
  processedRows?: number;
  totalRows?: number;
}

interface PhaseEvent {
  jobId: string;
  phase: string;
}

interface CompleteEvent {
  jobId: string;
  status: 'completed' | 'failed' | 'cancelled';
  error?: string;
  runId?: string;
  duration?: number;
}

interface FileProgressEvent {
  jobId: string;
  file: string;
  loaded: number;
  total: number;
}

export interface LogEntry {
  timestamp: string;
  type: string;
  message: string;
}

export interface StreamState {
  connected: boolean;
  currentPhase: string | null;
  progress: number;
  message: string;
  logs: LogEntry[];
  phases: Map<string, { status: 'pending' | 'running' | 'completed'; progress: number }>;
  fileProgress: Map<string, { loaded: number; total: number }>;
  completed: boolean;
  status: 'running' | 'completed' | 'failed' | 'cancelled' | null;
  error?: string;
}

export function useJobStream(jobId: string, enabled: boolean = true) {
  const { isAuthenticated } = useAuth();
  const [state, setState] = useState<StreamState>({
    connected: false,
    currentPhase: null,
    progress: 0,
    message: '',
    logs: [],
    phases: new Map(),
    fileProgress: new Map(),
    completed: false,
    status: null,
  });

  useEffect(() => {
    if (!enabled || !jobId || !isAuthenticated) return;

    // Get access token for SSE authentication (EventSource doesn't support custom headers)
    const accessToken = api.getAccessToken();
    if (!accessToken) {
      console.error('Cannot connect to job stream: access token unexpectedly unavailable despite isAuthenticated=true');
      setState(prev => ({ ...prev, connected: false }));
      return;
    }

    const eventSource = new EventSource(`/api/imports/jobs/${jobId}/stream?token=${accessToken}`, {
      withCredentials: true,
    });

    eventSource.onopen = () => {
      setState(prev => ({ ...prev, connected: true }));
    };

    eventSource.onerror = () => {
      setState(prev => ({ ...prev, connected: false }));
    };

    eventSource.addEventListener('progress', (event) => {
      const data: ProgressEvent = JSON.parse(event.data);
      setState(prev => ({
        ...prev,
        currentPhase: data.phase,
        progress: data.progress,
        message: data.message,
        phases: new Map(prev.phases).set(data.phase, { status: 'running', progress: data.progress }),
        logs: [...prev.logs, { timestamp: data.timestamp, type: 'progress', message: data.message }].slice(-100),
      }));
    });

    eventSource.addEventListener('phase_start', (event) => {
      const data: PhaseEvent = JSON.parse(event.data);
      setState(prev => ({
        ...prev,
        currentPhase: data.phase,
        phases: new Map(prev.phases).set(data.phase, { status: 'running', progress: 0 }),
        logs: [...prev.logs, { timestamp: new Date().toISOString(), type: 'phase_start', message: `Started phase: ${data.phase}` }].slice(-100),
      }));
    });

    eventSource.addEventListener('phase_complete', (event) => {
      const data: PhaseEvent = JSON.parse(event.data);
      setState(prev => ({
        ...prev,
        phases: new Map(prev.phases).set(data.phase, { status: 'completed', progress: 100 }),
        logs: [...prev.logs, { timestamp: new Date().toISOString(), type: 'phase_complete', message: `Completed phase: ${data.phase}` }].slice(-100),
      }));
    });

    eventSource.addEventListener('file_progress', (event) => {
      const data: FileProgressEvent = JSON.parse(event.data);
      setState(prev => ({
        ...prev,
        fileProgress: new Map(prev.fileProgress).set(data.file, { loaded: data.loaded, total: data.total }),
      }));
    });

    eventSource.addEventListener('complete', (event) => {
      const data: CompleteEvent = JSON.parse(event.data);
      setState(prev => ({
        ...prev,
        completed: true,
        status: data.status,
        error: data.error,
        logs: [...prev.logs, {
          timestamp: new Date().toISOString(),
          type: 'complete',
          message: data.status === 'completed' ? 'Import completed successfully' : `Import ${data.status}: ${data.error || ''}`
        }].slice(-100),
      }));
      eventSource.close();
    });

    return () => {
      eventSource.close();
    };
  }, [jobId, enabled, isAuthenticated]);

  return state;
}
