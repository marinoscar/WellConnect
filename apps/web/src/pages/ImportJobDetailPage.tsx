import { useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Container,
  Box,
  CircularProgress,
  Alert,
} from '@mui/material';
import { ImportJobDetail } from '../components/imports/ImportJobDetail';
import { ImportLogStream } from '../components/imports/ImportLogStream';
import { useImportJob, useCancelImportJob, useRetryImportJob } from '../hooks/useImportJobs';
import { useJobStream } from '../hooks/useJobStream';

const RUNNING_STATUSES = ['pending', 'downloading', 'extracting', 'loading', 'cleanup'];

export default function ImportJobDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { job, isLoading, error, fetchJob } = useImportJob();
  const { cancelJob } = useCancelImportJob();
  const { retryJob } = useRetryImportJob();

  const isJobRunning = job ? RUNNING_STATUSES.includes(job.status) : false;
  const streamState = useJobStream(id || '', isJobRunning);

  useEffect(() => {
    if (id) {
      fetchJob(id);
    }
  }, [id, fetchJob]);

  // Refresh job details when stream completes
  useEffect(() => {
    if (streamState.completed && id) {
      fetchJob(id);
    }
  }, [streamState.completed, id, fetchJob]);

  const handleCancel = async () => {
    if (!id) return;
    const success = await cancelJob(id);
    if (success) {
      fetchJob(id);
    }
  };

  const handleRetry = async () => {
    if (!id) return;
    const newJob = await retryJob(id);
    if (newJob) {
      navigate(`/imports/${newJob.id}`);
    }
  };

  const handleBack = () => {
    navigate('/imports');
  };

  if (isLoading && !job) {
    return (
      <Container maxWidth="lg">
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
          <CircularProgress />
        </Box>
      </Container>
    );
  }

  if (error || !job) {
    return (
      <Container maxWidth="lg">
        <Box sx={{ py: 4 }}>
          <Alert severity="error">
            {error || 'Job not found'}
          </Alert>
        </Box>
      </Container>
    );
  }

  return (
    <Container maxWidth="lg">
      <Box sx={{ py: 4 }}>
        <ImportJobDetail
          job={job}
          streamState={isJobRunning ? streamState : undefined}
          onCancel={handleCancel}
          onRetry={handleRetry}
          onBack={handleBack}
        />

        {(isJobRunning || streamState.logs.length > 0) && (
          <Box sx={{ mt: 3 }}>
            <ImportLogStream logs={streamState.logs} />
          </Box>
        )}
      </Box>
    </Container>
  );
}
