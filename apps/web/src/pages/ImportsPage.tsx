import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Container,
  Typography,
  Box,
  Button,
  Paper,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Grid,
  CircularProgress,
  Alert,
  TablePagination,
} from '@mui/material';
import { Add as AddIcon } from '@mui/icons-material';
import { ImportJobList } from '../components/imports/ImportJobList';
import { NewImportDialog } from '../components/imports/NewImportDialog';
import {
  useImportJobs,
  useRetryImportJob,
  useCancelImportJob,
} from '../hooks/useImportJobs';
import { useImportHandlers } from '../hooks/useImportHandlers';
import type { ImportJobStatus, ImportJob } from '../types/import';

const ALL_STATUSES: (ImportJobStatus | 'all')[] = [
  'all',
  'pending',
  'downloading',
  'extracting',
  'loading',
  'cleanup',
  'completed',
  'failed',
  'cancelled',
];

export default function ImportsPage() {
  const navigate = useNavigate();
  const { jobs, total, page: currentPage, limit, isLoading, error, fetchJobs } = useImportJobs();
  const { handlers, fetchHandlers } = useImportHandlers();
  const { retryJob } = useRetryImportJob();
  const { cancelJob } = useCancelImportJob();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<ImportJobStatus | 'all'>('all');
  const [handlerFilter, setHandlerFilter] = useState<string>('all');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  // Auto-refresh for running jobs
  const hasRunningJobs = jobs.some((job) =>
    ['downloading', 'extracting', 'loading', 'cleanup'].includes(job.status),
  );

  const loadJobs = useCallback(() => {
    fetchJobs({
      page: page + 1,
      limit: rowsPerPage,
      status: statusFilter === 'all' ? undefined : statusFilter,
      handlerType: handlerFilter === 'all' ? undefined : handlerFilter,
    });
  }, [page, rowsPerPage, statusFilter, handlerFilter, fetchJobs]);

  // Initial load and filter changes
  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  // Load handlers for filter
  useEffect(() => {
    fetchHandlers();
  }, [fetchHandlers]);

  // Auto-refresh running jobs every 5 seconds
  useEffect(() => {
    if (!hasRunningJobs) return;

    const interval = setInterval(() => {
      loadJobs();
    }, 5000);

    return () => clearInterval(interval);
  }, [hasRunningJobs, loadJobs]);

  const handleChangePage = (_: unknown, newPage: number) => {
    setPage(newPage);
  };

  const handleChangeRowsPerPage = (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    setRowsPerPage(parseInt(event.target.value, 10));
    setPage(0);
  };

  const handleRetry = async (id: string) => {
    await retryJob(id);
    loadJobs();
  };

  const handleCancel = async (id: string) => {
    await cancelJob(id);
    loadJobs();
  };

  const handleDialogSuccess = () => {
    setPage(0);
    loadJobs();
  };

  const handleJobClick = (job: ImportJob) => {
    navigate(`/imports/${job.id}`);
  };

  const enabledHandlers = handlers.filter((h) => h.enabled);

  return (
    <Container maxWidth="lg">
      <Box sx={{ py: 4 }}>
        <Box
          sx={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            mb: 3,
          }}
        >
          <Box>
            <Typography variant="h4" component="h1" gutterBottom>
              Data Imports
            </Typography>
            <Typography color="text.secondary">
              Manage and monitor data import jobs
            </Typography>
          </Box>
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => setDialogOpen(true)}
          >
            New Import
          </Button>
        </Box>

        <Paper sx={{ p: 2, mb: 2 }}>
          <Grid container spacing={2}>
            <Grid item xs={12} sm={6} md={4}>
              <FormControl fullWidth size="small">
                <InputLabel id="status-filter-label">Status</InputLabel>
                <Select
                  labelId="status-filter-label"
                  value={statusFilter}
                  label="Status"
                  onChange={(e) => {
                    setStatusFilter(e.target.value as ImportJobStatus | 'all');
                    setPage(0);
                  }}
                >
                  {ALL_STATUSES.map((status) => (
                    <MenuItem key={status} value={status}>
                      {status === 'all' ? 'All Statuses' : status}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Grid>
            <Grid item xs={12} sm={6} md={4}>
              <FormControl fullWidth size="small">
                <InputLabel id="handler-filter-label">Handler Type</InputLabel>
                <Select
                  labelId="handler-filter-label"
                  value={handlerFilter}
                  label="Handler Type"
                  onChange={(e) => {
                    setHandlerFilter(e.target.value);
                    setPage(0);
                  }}
                >
                  <MenuItem value="all">All Handlers</MenuItem>
                  {enabledHandlers.map((handler) => (
                    <MenuItem key={handler.type} value={handler.type}>
                      {handler.name}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Grid>
          </Grid>
        </Paper>

        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}

        {isLoading && jobs.length === 0 ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
            <CircularProgress />
          </Box>
        ) : (
          <>
            <ImportJobList
              jobs={jobs}
              onRetry={handleRetry}
              onCancel={handleCancel}
              onJobClick={handleJobClick}
            />
            {total > 0 && (
              <Paper sx={{ mt: 2 }}>
                <TablePagination
                  component="div"
                  count={total}
                  page={page}
                  onPageChange={handleChangePage}
                  rowsPerPage={rowsPerPage}
                  onRowsPerPageChange={handleChangeRowsPerPage}
                  rowsPerPageOptions={[5, 10, 25, 50]}
                />
              </Paper>
            )}
          </>
        )}
      </Box>

      <NewImportDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        onSuccess={handleDialogSuccess}
      />
    </Container>
  );
}
