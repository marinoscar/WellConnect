import { config } from 'dotenv';
import { resolve } from 'path';

// Enable BigInt JSON serialization for Jest worker communication
// This is needed because Jest workers cannot serialize BigInt values
(BigInt.prototype as any).toJSON = function() {
  return this.toString();
};

// Load test environment variables
config({ path: resolve(__dirname, '../.env.test') });

// Set test environment
process.env.NODE_ENV = 'test';

// Increase timeout for integration tests
jest.setTimeout(30000);

// Global test utilities
beforeAll(async () => {
  // Any global setup
});

afterAll(async () => {
  // Any global cleanup
});
