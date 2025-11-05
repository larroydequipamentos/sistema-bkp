import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    setupFiles: ['./tests/setup.js'],
    testTimeout: 30000,
    hookTimeout: 30000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: [
        'node_modules/',
        'tests/',
        '**/*.test.js',
        '**/*.spec.js',
        'coverage/',
        'dist/',
        'build/',
        'public/',
        'sessions/',
        'uploads/',
        'media/',
        'database/',
        'backup-scripts/',
        'scripts/',
        '*.config.js',
        '*.config.mjs'
      ],
      thresholds: {
        global: {
          branches: 70,
          functions: 70,
          lines: 70,
          statements: 70
        }
      }
    },
    include: [
      'tests/**/*.test.js',
      'tests/**/*.spec.js'
    ],
    exclude: [
      'node_modules/',
      'dist/',
      'build/',
      'coverage/'
    ]
  },
  resolve: {
    alias: {
      '@': './',
      '@services': './services',
      '@models': './models',
      '@routes': './routes',
      '@utils': './utils',
      '@database': './database',
      '@middleware': './middleware'
    }
  }
});

