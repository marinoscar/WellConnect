import {
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Chip,
  Box,
  Typography,
  IconButton,
  LinearProgress,
  Tooltip,
} from '@mui/material';
import {
  Refresh as RefreshIcon,
  Cancel as CancelIcon,
} from '@mui/icons-material';
import type { ImportJob, ImportJobStatus } from '../../types/import';

interface ImportJobListProps {
  jobs: ImportJob[];
  onRetry?: (id: string) => void;
  onCancel?: (id: string) => void;
  onJobClick?: (job: ImportJob) => void;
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
  'downloading',
  'extracting',
  'loading',
  'cleanup',
];

export function ImportJobList({
  jobs,
  onRetry,
  onCancel,
  onJobClick,
}: ImportJobListProps) {
  const formatDate = (dateString: string | undefined) => {
    if (!dateString) return 'N/A';
    const date = new Date(dateString);
    return date.toLocaleString();
  };

  const formatDuration = (
    startedAt: string | undefined,
    completedAt: string | undefined,
  ) => {
    if (!startedAt) return 'Not started';

    const start = new Date(startedAt).getTime();
    const end = completedAt ? new Date(completedAt).getTime() : Date.now();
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

  const calculateProgress = (job: ImportJob): number => {
    if (job.status === 'completed') return 100;
    if (job.status === 'failed' || job.status === 'cancelled') return 0;
    if (job.totalFiles === 0) return 0;

    return Math.round((job.processedFiles / job.totalFiles) * 100);
  };

  const truncateId = (id: string) => {
    return id.length > 8 ? `${id.substring(0, 8)}...` : id;
  };

  const isRunning = (status: ImportJobStatus) =>
    RUNNING_STATUSES.includes(status);

  if (jobs.length === 0) {
    return (
      <Box sx={{ p: 4, textAlign: 'center' }}>
        <Typography color="text.secondary">No import jobs found</Typography>
      </Box>
    );
  }

  return (
    <TableContainer component={Paper}>
      <Table>
        <TableHead>
          <TableRow>
            <TableCell>Job ID</TableCell>
            <TableCell>Handler</TableCell>
            <TableCell>Status</TableCell>
            <TableCell>Progress</TableCell>
            <TableCell>Duration</TableCell>
            <TableCell>Created</TableCell>
            <TableCell align="right">Actions</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {jobs.map((job) => (
            <TableRow
              key={job.id}
              hover
              onClick={() => onJobClick?.(job)}
              sx={{ cursor: onJobClick ? 'pointer' : 'default' }}
            >
              <TableCell>
                <Tooltip title={job.id}>
                  <Typography
                    variant="body2"
                    sx={{ fontFamily: 'monospace', fontSize: '0.875rem' }}
                  >
                    {truncateId(job.id)}
                  </Typography>
                </Tooltip>
              </TableCell>
              <TableCell>
                <Typography variant="body2">{job.handlerType}</Typography>
              </TableCell>
              <TableCell>
                <Chip
                  label={job.status}
                  color={STATUS_COLORS[job.status]}
                  size="small"
                  sx={{ textTransform: 'capitalize' }}
                />
                {job.currentPhase && (
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ display: 'block', mt: 0.5 }}
                  >
                    {job.currentPhase}
                  </Typography>
                )}
              </TableCell>
              <TableCell>
                <Box sx={{ minWidth: 100 }}>
                  {isRunning(job.status) ? (
                    <>
                      <LinearProgress
                        variant="determinate"
                        value={calculateProgress(job)}
                        sx={{ mb: 0.5 }}
                      />
                      <Typography variant="caption" color="text.secondary">
                        {job.processedFiles} / {job.totalFiles} files
                      </Typography>
                    </>
                  ) : job.status === 'completed' ? (
                    <Typography variant="caption" color="text.secondary">
                      {job.processedFiles} files processed
                    </Typography>
                  ) : (
                    <Typography variant="caption" color="text.secondary">
                      -
                    </Typography>
                  )}
                </Box>
              </TableCell>
              <TableCell>
                <Typography variant="body2">
                  {formatDuration(job.startedAt, job.completedAt)}
                </Typography>
              </TableCell>
              <TableCell>
                <Typography variant="body2" color="text.secondary">
                  {formatDate(job.createdAt)}
                </Typography>
              </TableCell>
              <TableCell align="right">
                <Box sx={{ display: 'flex', gap: 0.5, justifyContent: 'flex-end' }}>
                  {job.status === 'failed' && onRetry && (
                    <Tooltip title="Retry">
                      <IconButton
                        size="small"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRetry(job.id);
                        }}
                      >
                        <RefreshIcon />
                      </IconButton>
                    </Tooltip>
                  )}
                  {isRunning(job.status) && onCancel && (
                    <Tooltip title="Cancel">
                      <IconButton
                        size="small"
                        onClick={(e) => {
                          e.stopPropagation();
                          onCancel(job.id);
                        }}
                      >
                        <CancelIcon />
                      </IconButton>
                    </Tooltip>
                  )}
                </Box>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
