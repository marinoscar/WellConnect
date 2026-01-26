import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Typography,
  Box,
  Alert,
  CircularProgress,
} from '@mui/material';
import { useImportHandlers } from '../../hooks/useImportHandlers';
import { useCreateImportJob } from '../../hooks/useImportJobs';

interface NewImportDialogProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export function NewImportDialog({
  open,
  onClose,
  onSuccess,
}: NewImportDialogProps) {
  const { handlers, isLoading, error: handlersError, fetchHandlers } = useImportHandlers();
  const { createJob, isCreating, error: createError } = useCreateImportJob();

  const [selectedHandler, setSelectedHandler] = useState('');

  // Fetch handlers when dialog opens
  useEffect(() => {
    if (open) {
      fetchHandlers();
    }
  }, [open, fetchHandlers]);

  // Reset selection when dialog opens
  useEffect(() => {
    if (open) {
      setSelectedHandler('');
    }
  }, [open]);

  const handleCreate = async () => {
    if (!selectedHandler) return;

    const result = await createJob({ handlerType: selectedHandler });
    if (result) {
      onSuccess?.();
      onClose();
    }
  };

  const selectedHandlerInfo = handlers.find((h) => h.type === selectedHandler);

  const enabledHandlers = handlers.filter((h) => h.enabled);

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Create New Import Job</DialogTitle>
      <DialogContent>
        {isLoading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            <CircularProgress />
          </Box>
        ) : handlersError ? (
          <Alert severity="error" sx={{ mb: 2 }}>
            {handlersError}
          </Alert>
        ) : enabledHandlers.length === 0 ? (
          <Alert severity="info">No import handlers are currently available.</Alert>
        ) : (
          <>
            <FormControl fullWidth sx={{ mt: 2 }}>
              <InputLabel id="handler-select-label">Import Handler</InputLabel>
              <Select
                labelId="handler-select-label"
                value={selectedHandler}
                label="Import Handler"
                onChange={(e) => setSelectedHandler(e.target.value)}
              >
                {enabledHandlers.map((handler) => (
                  <MenuItem key={handler.type} value={handler.type}>
                    {handler.name}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            {selectedHandlerInfo && (
              <Box sx={{ mt: 2, p: 2, bgcolor: 'background.default', borderRadius: 1 }}>
                <Typography variant="body2" color="text.secondary">
                  {selectedHandlerInfo.description}
                </Typography>
              </Box>
            )}

            {createError && (
              <Alert severity="error" sx={{ mt: 2 }}>
                {createError}
              </Alert>
            )}
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={isCreating}>
          Cancel
        </Button>
        <Button
          onClick={handleCreate}
          variant="contained"
          disabled={!selectedHandler || isCreating || isLoading}
        >
          {isCreating ? <CircularProgress size={24} /> : 'Create'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
