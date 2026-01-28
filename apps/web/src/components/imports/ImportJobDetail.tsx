import { useState, useEffect } from 'react';
import {
  Box,
  Paper,
  Typography,
  Chip,
  LinearProgress,
  Button,
  Grid,
  Divider,
  List,
  ListItem,
  CircularProgress,
} from '@mui/material';
import {
  CheckCircle as CheckIcon,
  RadioButtonUnchecked as PendingIcon,
  PlayArrow as RunningIcon,
  Cancel as CancelIcon,
  Refresh as RefreshIcon,
  ArrowBack as BackIcon,
} from '@mui/icons-material';
import type { ImportJob, ImportJobStatus } from '../../types/import';
import type { StreamState } from '../../hooks/useJobStream';

interface ImportJobDetailProps {
  job: ImportJob;
  streamState?: StreamState;
  onCancel?: () => void;
  onRetry?: () => void;
  onBack?: () => void;
}

const STATUS_COLORS: Record<
  ImportJobStatus,
  'default' | 'primary' | 'success' | 'error' | 'warning'
> = {
  pending: 'default',
  downloading: 'primary',
  extracting: 'primary',
  loading: 'primary',
  cleanup: 'primary',
  completed: 'success',
  failed: 'error',
  cancelled: 'warning',
};

const RUNNING_STATUSES: ImportJobStatus[] = [
  'pending',
  'downloading',
  'extracting',
  'loading',
  'cleanup',
];

const PHASE_ORDER = ['downloading', 'extracting', 'loading', 'cleanup'];

// Map backend phase names to frontend phase names
const PHASE_NAME_MAP: Record<string, string> = {
  download: 'downloading',
  extract: 'extracting',
  load: 'loading',
  cleanup: 'cleanup',
  // Also map the status values which match frontend names
  downloading: 'downloading',
  extracting: 'extracting',
  loading: 'loading',
};

const normalizePhase = (phase: string | null | undefined): string | null => {
  if (!phase) return null;
  return PHASE_NAME_MAP[phase] || phase;
};

export function ImportJobDetail({
  job,
  streamState,
  onCancel,
  onRetry,
  onBack,
}: ImportJobDetailProps) {
  // State to trigger re-render for live duration updates
  const [now, setNow] = useState(Date.now());
  const isRunning = RUNNING_STATUSES.includes(job.status);

  // Update duration every minute while job is running
  useEffect(() => {
    if (isRunning && !job.completedAt) {
      const interval = setInterval(() => setNow(Date.now()), 60000);
      return () => clearInterval(interval);
    }
  }, [isRunning, job.completedAt]);

  const formatDuration = (
    startedAt: string | undefined,
    completedAt: string | undefined,
  ) => {
    if (!startedAt) return 'Not started';

    const start = new Date(startedAt).getTime();
    const end = completedAt ? new Date(completedAt).getTime() : now;
    const durationMs = end - start;

    const seconds = Math.floor(durationMs / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);

    if (hours > 0) {
      return `${hours}h ${minutes % 60}m`;
    } else if (minutes > 0) {
      return `${minutes}m ${seconds % 60}s`;
    } else {
      return `${seconds}s`;
    }
  };

  const formatBytes = (bytes: number) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
  };

  const formatNumber = (num: string | number) => {
    const n = typeof num === 'string' ? parseInt(num, 10) : num;
    if (isNaN(n)) return '0';
    return n.toLocaleString();
  };

  const canCancel = isRunning && onCancel;
  const canRetry = (job.status === 'failed' || job.status === 'cancelled') && onRetry;

  // Derive phase status from job.status (database) as source of truth
  // Use streamState only to enhance with real-time progress data
  const getPhaseStatus = (phase: string): 'pending' | 'running' | 'completed' => {
    const phaseIndex = PHASE_ORDER.indexOf(phase);

    // If job is completed, all phases are completed
    if (job.status === 'completed') {
      return 'completed';
    }

    // If job is failed/cancelled, use currentPhase to determine which phase failed
    if (job.status === 'failed' || job.status === 'cancelled') {
      const normalizedJobPhase = normalizePhase(job.currentPhase);
      const failedPhaseIndex = normalizedJobPhase
        ? PHASE_ORDER.indexOf(normalizedJobPhase)
        : PHASE_ORDER.indexOf(job.status);
      if (phaseIndex < failedPhaseIndex) return 'completed';
      if (phaseIndex === failedPhaseIndex) return 'running'; // Show as running (was in progress when failed)
      return 'pending';
    }

    // For running jobs, use real-time streamState.currentPhase if available
    // Normalize the phase name since backend uses 'download' but frontend uses 'downloading'
    const normalizedStreamPhase = normalizePhase(streamState?.currentPhase);
    const currentPhase = normalizedStreamPhase || job.status;
    const currentPhaseIndex = PHASE_ORDER.indexOf(currentPhase);

    if (currentPhaseIndex === -1 || phaseIndex === -1) {
      // If current phase doesn't match phase order (e.g., 'pending'), check stream data
      // Try both frontend and backend phase names in the phases map
      const backendPhase = Object.entries(PHASE_NAME_MAP).find(([, v]) => v === phase)?.[0];
      if (streamState?.phases.has(phase)) {
        return streamState.phases.get(phase)!.status;
      }
      if (backendPhase && streamState?.phases.has(backendPhase)) {
        return streamState.phases.get(backendPhase)!.status;
      }
      return 'pending';
    }

    if (phaseIndex < currentPhaseIndex) return 'completed';
    if (phaseIndex === currentPhaseIndex) return 'running';
    return 'pending';
  };

  const getPhaseProgress = (phase: string): number => {
    // Try both frontend and backend phase names in the phases map
    if (streamState?.phases.has(phase)) {
      return streamState.phases.get(phase)!.progress;
    }
    const backendPhase = Object.entries(PHASE_NAME_MAP).find(([, v]) => v === phase)?.[0];
    if (backendPhase && streamState?.phases.has(backendPhase)) {
      return streamState.phases.get(backendPhase)!.progress;
    }

    const status = getPhaseStatus(phase);
    if (status === 'completed') return 100;
    if (status === 'pending') return 0;

    // For running phase without stream data, show indeterminate
    return 0;
  };

  const renderPhaseIcon = (status: 'pending' | 'running' | 'completed') => {
    switch (status) {
      case 'completed':
        return <CheckIcon sx={{ color: 'success.main', fontSize: 20 }} />;
      case 'running':
        return <RunningIcon sx={{ color: 'primary.main', fontSize: 20 }} />;
      case 'pending':
        return <PendingIcon sx={{ color: 'text.disabled', fontSize: 20 }} />;
    }
  };

  const renderFileProgress = () => {
    if (!streamState?.fileProgress || streamState.fileProgress.size === 0) {
      return null;
    }

    return (
      <Box sx={{ mt: 2, ml: 4 }}>
        {Array.from(streamState.fileProgress.entries()).map(([file, progress]) => {
          const percent = progress.total > 0 ? Math.round((progress.loaded / progress.total) * 100) : 0;
          return (
            <Box key={file} sx={{ mb: 1 }}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
                <Typography variant="caption" sx={{ fontFamily: 'monospace' }}>
                  {file}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {formatBytes(progress.loaded)} / {formatBytes(progress.total)}
                </Typography>
              </Box>
              <LinearProgress variant="determinate" value={percent} sx={{ height: 4 }} />
            </Box>
          );
        })}
      </Box>
    );
  };

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', mb: 3 }}>
        {onBack && (
          <Button
            startIcon={<BackIcon />}
            onClick={onBack}
            sx={{ mr: 2 }}
          >
            Back
          </Button>
        )}
        <Box sx={{ flex: 1 }}>
          <Typography variant="h5" component="h1" gutterBottom>
            Import Job Details
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ fontFamily: 'monospace' }}>
            {job.id}
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', gap: 1 }}>
          {canRetry && (
            <Button
              variant="outlined"
              startIcon={<RefreshIcon />}
              onClick={onRetry}
            >
              Retry
            </Button>
          )}
          {canCancel && (
            <Button
              variant="outlined"
              color="error"
              startIcon={<CancelIcon />}
              onClick={onCancel}
            >
              Cancel
            </Button>
          )}
        </Box>
      </Box>

      <Grid container spacing={3}>
        <Grid item xs={12} md={8}>
          <Paper sx={{ p: 3, mb: 3 }}>
            <Typography variant="h6" gutterBottom>
              Status
            </Typography>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 2 }}>
              <Chip
                label={job.status}
                color={STATUS_COLORS[job.status]}
                sx={{ textTransform: 'capitalize' }}
              />
              {streamState?.connected && (
                <Chip
                  label="Live"
                  color="success"
                  size="small"
                  icon={<CircularProgress size={12} sx={{ color: 'inherit' }} />}
                />
              )}
            </Box>

            {streamState?.message && (
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                {streamState.message}
              </Typography>
            )}

            <Divider sx={{ my: 2 }} />

            <Typography variant="h6" gutterBottom>
              Phases
            </Typography>

            <List>
              {PHASE_ORDER.map((phase) => {
                const status = getPhaseStatus(phase);
                const progress = getPhaseProgress(phase);

                return (
                  <ListItem key={phase} sx={{ py: 1, px: 0 }}>
                    <Box sx={{ width: '100%' }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
                        {renderPhaseIcon(status)}
                        <Typography
                          variant="body1"
                          sx={{
                            ml: 1,
                            textTransform: 'capitalize',
                            fontWeight: status === 'running' ? 600 : 400,
                          }}
                        >
                          {phase}
                        </Typography>
                      </Box>
                      {status !== 'pending' && (
                        <Box sx={{ ml: 4 }}>
                          <LinearProgress
                            variant={status === 'running' && progress === 0 ? 'indeterminate' : 'determinate'}
                            value={progress}
                            sx={{ height: 6, borderRadius: 1 }}
                          />
                          {status === 'running' && progress > 0 && (
                            <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: 'block' }}>
                              {progress}%
                            </Typography>
                          )}
                        </Box>
                      )}
                      {status === 'running' && phase === 'loading' && renderFileProgress()}
                    </Box>
                  </ListItem>
                );
              })}
            </List>
          </Paper>
        </Grid>

        <Grid item xs={12} md={4}>
          <Paper sx={{ p: 3 }}>
            <Typography variant="h6" gutterBottom>
              Information
            </Typography>

            <Box sx={{ mb: 2 }}>
              <Typography variant="caption" color="text.secondary">
                Handler Type
              </Typography>
              <Typography variant="body2">{job.handlerType}</Typography>
            </Box>

            <Divider sx={{ my: 2 }} />

            <Box sx={{ mb: 2 }}>
              <Typography variant="caption" color="text.secondary">
                Duration
              </Typography>
              <Typography variant="body2">
                {formatDuration(job.startedAt, job.completedAt)}
              </Typography>
            </Box>

            <Divider sx={{ my: 2 }} />

            <Box sx={{ mb: 2 }}>
              <Typography variant="caption" color="text.secondary">
                Files Processed
              </Typography>
              <Typography variant="body2">
                {formatNumber(job.processedFiles)} / {formatNumber(job.totalFiles)}
              </Typography>
            </Box>

            <Divider sx={{ my: 2 }} />

            <Box sx={{ mb: 2 }}>
              <Typography variant="caption" color="text.secondary">
                Rows Processed
              </Typography>
              <Typography variant="body2">
                {formatNumber(job.processedRows)} / {formatNumber(job.totalRows)}
              </Typography>
            </Box>

            {job.currentFile && (
              <>
                <Divider sx={{ my: 2 }} />
                <Box sx={{ mb: 2 }}>
                  <Typography variant="caption" color="text.secondary">
                    Current File
                  </Typography>
                  <Typography
                    variant="body2"
                    sx={{
                      fontFamily: 'monospace',
                      fontSize: '0.75rem',
                      wordBreak: 'break-all',
                    }}
                  >
                    {job.currentFile}
                  </Typography>
                </Box>
              </>
            )}

            <Divider sx={{ my: 2 }} />

            <Box sx={{ mb: 2 }}>
              <Typography variant="caption" color="text.secondary">
                Created
              </Typography>
              <Typography variant="body2">
                {new Date(job.createdAt).toLocaleString()}
              </Typography>
            </Box>

            {job.startedAt && (
              <>
                <Divider sx={{ my: 2 }} />
                <Box sx={{ mb: 2 }}>
                  <Typography variant="caption" color="text.secondary">
                    Started
                  </Typography>
                  <Typography variant="body2">
                    {new Date(job.startedAt).toLocaleString()}
                  </Typography>
                </Box>
              </>
            )}

            {job.completedAt && (
              <>
                <Divider sx={{ my: 2 }} />
                <Box sx={{ mb: 2 }}>
                  <Typography variant="caption" color="text.secondary">
                    Completed
                  </Typography>
                  <Typography variant="body2">
                    {new Date(job.completedAt).toLocaleString()}
                  </Typography>
                </Box>
              </>
            )}

            {job.runId && (
              <>
                <Divider sx={{ my: 2 }} />
                <Box>
                  <Typography variant="caption" color="text.secondary">
                    Run ID
                  </Typography>
                  <Typography
                    variant="body2"
                    sx={{
                      fontFamily: 'monospace',
                      fontSize: '0.75rem',
                      wordBreak: 'break-all',
                    }}
                  >
                    {job.runId}
                  </Typography>
                </Box>
              </>
            )}
          </Paper>
        </Grid>
      </Grid>
    </Box>
  );
}
