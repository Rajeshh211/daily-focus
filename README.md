# Daily Focus - To-Do & Task Tracker

A simple, privacy-focused Chrome Extension for managing daily tasks, reminders, and productivity.

Daily Focus was developed in two phases, starting with a standalone Chrome Extension and evolving into an AI-enhanced task management solution.

## Phase 1: Chrome Extension Development

Built a Chrome Extension to help users organize daily activities.

### Key Features
- Natural language task creation
- Recurring tasks and reminders
- Task priority management
- Daily progress tracking and streaks
- Desktop notifications
- Optional water reminders
- Task backup and restore
- Light and dark mode
- Offline functionality

## Phase 2: AI Integration & Performance Testing

Extended Daily Focus with Google Gemini integration to convert natural language into structured tasks.

### Key Features
- Google Gemini API integration
- Local Node.js backend
- Structured JSON responses
- JSON Schema validation using Ajv
- Automatic retry handling
- AI model benchmarking and comparison
- Existing offline functionality preserved

### Benchmark Highlights

Two Gemini models were evaluated using five task instructions each.

- **Gemini 3.5 Flash:** All five requests timed out.
- **Gemini 3.5 Flash-Lite:** Five successful responses with valid JSON.
- **Average Flash-Lite latency:** 0.53 seconds.

These results reflect the recorded test runs, not general model performance.

## Project Structure

- `daily-focus/` - Chrome Extension source code
- `server/` - AI integration, validation, and benchmarking
- `demo/` - Project demonstrations
- `dev/` - Development and testing resources

## Documentation

For complete features, installation instructions, architecture, benchmark results, testing, and known limitations:

**[View Detailed Project Documentation](daily-focus/README.md)**

## Project Status

- ✅ Phase 1: Chrome Extension Development — Completed
- ✅ Phase 2: AI Integration & Performance Testing — Completed

## Author

**Rajesh Burnwal**

GitHub: https://github.com/Rajeshh211
