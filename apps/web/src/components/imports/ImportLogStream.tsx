import { useRef, useEffect, useState } from 'react';
import {
  Paper,
  Box,
  Typography,
  IconButton,
  Tooltip,
  FormControlLabel,
  Switch,
  CircularProgress,
} from '@mui/material';
import { ContentCopy as CopyIcon } from '@mui/icons-material';
import type { LogEntry } from '../../hooks/useJobStream';

interface ImportLogStreamProps {
  logs: LogEntry[];
}

export function ImportLogStream({ logs }: ImportLogStreamProps) {
  const logEndRef = useRef<HTMLDivElement>(null);
  const [autoScroll, setAutoScroll] = useState(true);

  useEffect(() => {
    if (autoScroll && logEndRef.current) {
      logEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [logs, autoScroll]);

  const handleCopyLogs = () => {
    const logText = logs
      .map(log => `[${new Date(log.timestamp).toLocaleTimeString()}] ${log.message}`)
      .join('\n');
    navigator.clipboard.writeText(logText);
  };

  const formatTimestamp = (timestamp: string) => {
    const date = new Date(timestamp);
    return date.toLocaleTimeString();
  };

  const getLogColor = (type: string) => {
    switch (type) {
      case 'phase_start':
        return 'primary.main';
      case 'phase_complete':
        return 'success.main';
      case 'complete':
        return 'success.main';
      case 'error':
        return 'error.main';
      default:
        return 'text.primary';
    }
  };

  if (logs.length === 0) {
    return (
      <Paper sx={{ p: 2 }}>
        <Box sx={{ mb: 2 }}>
          <Typography variant="h6">Import Log</Typography>
        </Box>
        <Box
          sx={{
            height: 200,
            bgcolor: 'grey.900',
            color: 'grey.100',
            p: 2,
            borderRadius: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 2,
          }}
        >
          <CircularProgress size={24} sx={{ color: 'grey.500' }} />
          <Typography
            sx={{
              color: 'grey.500',
              fontFamily: 'monospace',
              fontSize: '0.875rem',
            }}
          >
            Waiting for log output...
          </Typography>
        </Box>
      </Paper>
    );
  }

  return (
    <Paper sx={{ p: 2 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
        <Typography variant="h6">Import Log</Typography>
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
          <FormControlLabel
            control={
              <Switch
                checked={autoScroll}
                onChange={(e) => setAutoScroll(e.target.checked)}
                size="small"
              />
            }
            label={<Typography variant="caption">Auto-scroll</Typography>}
          />
          <Tooltip title="Copy logs">
            <IconButton size="small" onClick={handleCopyLogs}>
              <CopyIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
      </Box>

      <Box
        sx={{
          maxHeight: 400,
          overflowY: 'auto',
          bgcolor: 'grey.900',
          color: 'grey.100',
          p: 2,
          borderRadius: 1,
          fontFamily: 'monospace',
          fontSize: '0.875rem',
        }}
      >
        {logs.map((log, index) => (
          <Box key={index} sx={{ mb: 0.5 }}>
            <Typography
              component="span"
              sx={{
                color: 'grey.500',
                mr: 1,
                fontFamily: 'monospace',
                fontSize: '0.75rem',
              }}
            >
              [{formatTimestamp(log.timestamp)}]
            </Typography>
            <Typography
              component="span"
              sx={{
                color: getLogColor(log.type),
                fontFamily: 'monospace',
                fontSize: '0.875rem',
              }}
            >
              {log.message}
            </Typography>
          </Box>
        ))}
        <div ref={logEndRef} />
      </Box>
    </Paper>
  );
}
