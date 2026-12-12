/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: { module: 'commonjs', esModuleInterop: true, experimentalDecorators: true, emitDecoratorMetadata: true, types: ['jest', 'node'] } }],
  },
};
