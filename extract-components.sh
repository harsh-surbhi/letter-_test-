#!/bin/bash
set -e

echo "╔════════════════════════════════════════════════════════════════╗"
echo "║       LETTERS COMPONENTS - Extract from DASHBOARD              ║"
echo "╚════════════════════════════════════════════════════════════════╝"
echo ""

DASHBOARD_DIR="/home/harsh/Desktop/APPS/DASHBOARD"
LETTERS_DIR="$(dirname "$0")"

if [ ! -d "$DASHBOARD_DIR" ]; then
    echo "❌ Error: DASHBOARD directory not found at $DASHBOARD_DIR"
    exit 1
fi

if [ ! -d "$LETTERS_DIR/frontend/src" ]; then
    echo "❌ Error: Run setup-letters-frontend.sh first!"
    exit 1
fi

echo "📦 Copying Letters frontend components..."
mkdir -p "$LETTERS_DIR/frontend/src/components/letters"
cp -r "$DASHBOARD_DIR/frontend/src/components/letters/"* "$LETTERS_DIR/frontend/src/components/letters/" 2>/dev/null || true

echo "📦 Copying Lexical editor components..."
# Lexical has nested structure
if [ -d "$DASHBOARD_DIR/frontend/src/components/letters/lexical" ]; then
    mkdir -p "$LETTERS_DIR/frontend/src/components/letters/lexical"
    cp -r "$DASHBOARD_DIR/frontend/src/components/letters/lexical/"* "$LETTERS_DIR/frontend/src/components/letters/lexical/"
fi

echo "📦 Copying shared components (if needed)..."
if [ -d "$DASHBOARD_DIR/frontend/src/utils" ]; then
    mkdir -p "$LETTERS_DIR/frontend/src/utils"
    cp "$DASHBOARD_DIR/frontend/src/utils/"*.ts "$LETTERS_DIR/frontend/src/utils/" 2>/dev/null || true
fi

echo "📦 Copying Letters backend files..."
if [ -d "$LETTERS_DIR/backend/src" ]; then
    # Copy routes
    cp "$DASHBOARD_DIR/backend/src/routes/letters.ts" "$LETTERS_DIR/backend/src/routes/" 2>/dev/null || echo "  ⚠️  letters.ts route not found"
    
    # Copy controllers
    cp "$DASHBOARD_DIR/backend/src/controllers/letters.ts" "$LETTERS_DIR/backend/src/controllers/" 2>/dev/null || echo "  ⚠️  letters.ts controller not found"
    
    # Copy models if they exist
    mkdir -p "$LETTERS_DIR/backend/src/models"
    cp "$DASHBOARD_DIR/backend/src/models/letter"*.ts "$LETTERS_DIR/backend/src/models/" 2>/dev/null || true
fi

echo ""
echo "✅ Component extraction complete!"
echo ""
echo "Files extracted:"
echo "  Frontend: $(find $LETTERS_DIR/frontend/src/components/letters -type f 2>/dev/null | wc -l) files"
echo "  Backend:  $(find $LETTERS_DIR/backend/src -type f -name "*.ts" 2>/dev/null | wc -l) files"
echo ""
echo "⚠️  IMPORTANT: Letters portal needs:"
echo "  1. Lexical editor properly configured"
echo "  2. All dependencies (dompurify, html2canvas, jspdf, qrcode)"
echo "  3. API endpoint URLs updated"
echo "  4. Signature management setup"
echo "  5. PDF generation tested"
echo ""
