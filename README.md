# SAFISH PLUS POS

A comprehensive Fish Point of Sale (POS) and Inventory Management System built with modern web technologies and Electron for desktop deployment.

## 📋 Overview

SA Fish Plus is a desktop application designed for managing fish inventory, sales, suppliers, and generating reports. It features a clean, modern UI with multi-language support and robust data management through SQLite.

## ✨ Features

- **Inventory Management**: Track fish stock with real-time status updates
- **Sales Tracking**: Record sales transactions with detailed receipts
- **Supplier Management**: Manage supplier information and relationships
- **Reports & Analytics**: Generate comprehensive reports with charts and data visualization
- **Multi-language Support**: English and Urdu language support with RTL text handling
- **Export Capabilities**: Export data to Excel and PDF formats
- **Receipt Printing**: Generate and print professional receipts
- **Search & Filtering**: Advanced search and filtering across all data
- **Data Validation**: Comprehensive input validation and error handling

## 🛠️ Tech Stack

### Frontend
- **React 19** - Modern React with latest features
- **Mantine UI** - Modern, accessible component library
- **Tailwind CSS v4** - Utility-first CSS framework
- **Vite** - Fast build tool and dev server
- **i18next** - Internationalization framework
- **Recharts** - Data visualization library

### Backend
- **Electron** - Cross-platform desktop app framework
- **SQLite** - Local database with better-sqlite3
- **Node.js** - Runtime for main process

### Development Tools
- **ESLint** - Code linting
- **Prettier** - Code formatting
- **Electron Builder** - Application packaging
- **Concurrently** - Run multiple commands simultaneously

## 🚀 Installation

### Prerequisites
- Node.js (v16 or higher)
- npm or yarn

### Setup
```bash
# Clone the repository
git clone https://github.com/haris936hk/sa-fish-plus.git
cd sa-fish-plus

# Install dependencies
npm install

# Start development mode
npm run dev
```

## 📖 Usage

### Development Commands
```bash
# Start full application (React + Electron)
npm run dev

# Start only React development server
npm run dev:renderer

# Start only Electron process
npm run dev:electron

# Build for production
npm run build

# Lint code
npm run lint

# Fix linting issues
npm run lint:fix

# Format code
npm run format
```

### Application Features
1. **Dashboard**: Overview of inventory status and recent sales
2. **Inventory**: Manage fish stock, add/edit items, track quantities
3. **Sales**: Process sales transactions and generate receipts
4. **Suppliers**: Manage supplier contacts and information
5. **Reports**: View analytics, generate reports, export data

## 🏗️ Architecture

The application follows a strict separation of concerns using Electron's IPC (Inter-Process Communication) architecture:

### Main Process (`src/main/`)
- Electron application lifecycle
- Database operations (SQLite)
- File system operations
- IPC handlers for data operations
- Export/print functionality

### Renderer Process (`src/renderer/`)
- React application UI
- User interactions
- Data display and forms
- IPC calls to main process

### Key Principles
- **Security**: Database operations only in main process
- **Modularity**: CommonJS in main, ESM in renderer
- **Performance**: Efficient IPC communication
- **Maintainability**: Clear separation of business logic

## 📁 Project Structure

```
src/
├── main/                    # Electron main process
│   ├── index.js            # Application entry point
│   ├── database.js         # SQLite database operations
│   ├── ipc-handlers.js     # IPC communication handlers
│   ├── preload.js          # Context bridge for renderer
│   ├── config.js           # Application configuration
│   ├── validation.js       # Data validation logic
│   └── workers/            # Background workers
├── renderer/               # React frontend
│   ├── index.html          # Main HTML file
│   ├── vite.config.js      # Vite configuration
│   └── src/
│       ├── App.jsx         # Main React component
│       ├── main.jsx        # React entry point
│       ├── components/     # Reusable UI components
│       ├── hooks/          # Custom React hooks
│       ├── locales/        # Translation files
│       ├── styles/         # CSS styles
│       └── utils/          # Utility functions
```

## 🔧 Configuration

### Database
- SQLite database stored locally
- Automatic schema initialization
- Data persistence across sessions

### Internationalization
- English and Urdu support
- RTL text handling for Urdu
- Dynamic language switching

### Build Configuration
- Electron Builder for packaging
- Cross-platform builds (Windows, macOS, Linux)
- Custom build configurations in `electron-builder.yml`

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

### Development Guidelines
- Follow the existing code style
- Use functional components and hooks
- Keep business logic out of components
- Test IPC handlers thoroughly
- Update documentation for new features

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 🙏 Acknowledgments

- Built with [Electron](https://electronjs.org/)
- UI components by [Mantine](https://mantine.dev/)
- Icons by [Tabler Icons](https://tabler-icons.io/) and [Lucide](https://lucide.dev/)
- Charts by [Recharts](https://recharts.org/)

## 📞 Support

For support, please open an issue on GitHub or contact the development team.

---

**Note**: This application is designed for desktop use and requires Electron runtime. Web browser compatibility is not supported.