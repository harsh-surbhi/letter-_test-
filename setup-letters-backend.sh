#!/bin/bash
set -e

echo "╔════════════════════════════════════════════════════════════════╗"
echo "║        LETTERS PORTAL - Backend Setup (Express + TS)           ║"
echo "╚════════════════════════════════════════════════════════════════╝"
echo ""

cd "$(dirname "$0")"

# Create backend directory
mkdir -p backend
cd backend

echo "📦 Creating package.json..."
cat > package.json << 'EOF'
{
  "name": "letters-portal-backend",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/server.ts",
    "build": "tsc",
    "start": "node dist/server.js"
  },
  "dependencies": {
    "express": "^4.18.2",
    "cors": "^2.8.5",
    "mysql2": "^3.6.5",
    "dotenv": "^16.3.1",
    "jsonwebtoken": "^9.0.2",
    "bcrypt": "^5.1.1",
    "multer": "^1.4.5-lts.1",
    "qrcode": "^1.5.3"
  },
  "devDependencies": {
    "@types/express": "^4.17.21",
    "@types/cors": "^2.8.17",
    "@types/node": "^20.10.6",
    "@types/jsonwebtoken": "^9.0.5",
    "@types/bcrypt": "^5.0.2",
    "@types/multer": "^1.4.11",
    "@types/qrcode": "^1.5.5",
    "typescript": "^5.3.3",
    "tsx": "^4.7.0"
  }
}
EOF

echo "⚙️  Creating tsconfig.json..."
cat > tsconfig.json << 'EOF'
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "ESNext",
    "moduleResolution": "node",
    "lib": ["ES2020"],
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist"]
}
EOF

echo "📁 Creating source structure..."
mkdir -p src/{routes,controllers,middleware,models,utils,types}

echo "⚙️  Creating .env template..."
cat > .env.example << 'EOF'
PORT=5004
NODE_ENV=development
DB_HOST=localhost
DB_USER=root
DB_PASSWORD=root
DB_NAME=easyreminder
JWT_SECRET=your-jwt-secret-here
CORS_ORIGIN=http://localhost:3003
UPLOAD_DIR=./uploads
EOF

echo "📦 Creating server.ts..."
cat > src/server.ts << 'EOF'
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5004;

// Middleware
app.use(cors({
  origin: process.env.CORS_ORIGIN || 'http://localhost:3003',
  credentials: true
}));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'Letters Portal Backend' });
});

// Routes will be added here
// app.use('/api/letters', lettersRoutes);

// Error handling
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Error:', err);
  res.status(err.status || 500).json({
    error: err.message || 'Internal server error'
  });
});

app.listen(PORT, () => {
  console.log(`✅ Letters Portal Backend running on port ${PORT}`);
  console.log(`📍 Health check: http://localhost:${PORT}/health`);
});
EOF

echo "📁 Creating .gitignore..."
cat > .gitignore << 'EOF'
# Dependencies
node_modules

# Environment
.env
.env.local

# Build
dist

# Uploads
uploads

# Logs
logs
*.log
npm-debug.log*

# IDE
.vscode
.idea
*.swp
*.swo
EOF

echo ""
echo "✅ Backend structure created!"
echo ""
echo "Next steps:"
echo "  1. cd backend"
echo "  2. cp .env.example .env"
echo "  3. Edit .env with your database credentials"
echo "  4. npm install"
echo "  5. npm run dev (starts on port 5004)"
echo ""
