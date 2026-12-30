#!/usr/bin/env node
'use strict'

/**
 * Generates a YUV4MPEG2 video showing EAN-13 barcode 4006381333931.
 * Pure Node, no dependencies. Runnable as CLI: node generate-ean13-video.cjs <out.y4m>
 */

const fs = require('fs')
const path = require('path')

// EAN-13 encoding tables
const L_PATTERNS = [
  '0001101', '0011001', '0010011', '0111101', '0100011',
  '0110001', '0101111', '0111011', '0110111', '0001011'
]

const G_PATTERNS = [
  '0100111', '0110011', '0011011', '0100001', '0011101',
  '0111001', '0000101', '0010001', '0001001', '0010111'
]

const R_PATTERNS = [
  '1110010', '1100110', '1101100', '1000010', '1011100',
  '1001110', '1010000', '1000100', '1001000', '1110100'
]

// Parity table: first digit determines L/G pattern for digits 2-7
const PARITY_TABLE = [
  'LLLLLL', // 0
  'LLGLGG', // 1
  'LLGGLG', // 2
  'LLGGGL', // 3
  'LGLLGG', // 4
  'LGGLLG', // 5
  'LGGGLL', // 6
  'LGLGLG', // 7
  'LGLGGL', // 8
  'LGGLGL'  // 9
]

/**
 * Encodes an EAN-13 barcode string to binary module pattern.
 * Returns array of 0/1 values (95 modules total).
 */
function encodeEan13(code) {
  if (code.length !== 13 || !/^\d{13}$/.test(code)) {
    throw new Error('Invalid EAN-13 code: must be exactly 13 digits')
  }

  const modules = []

  // Start guard: 101
  modules.push(1, 0, 1)

  // First digit: parity pattern (not encoded as bars)
  const firstDigit = parseInt(code[0], 10)
  const parityPattern = PARITY_TABLE[firstDigit]

  // Digits 2-7: left half using L/G patterns based on parity
  for (let i = 0; i < 6; i++) {
    const digit = parseInt(code[i + 1], 10)
    const pattern = parityPattern[i] === 'L' ? L_PATTERNS[digit] : G_PATTERNS[digit]
    modules.push(...pattern.split('').map(Number))
  }

  // Middle guard: 01010
  modules.push(0, 1, 0, 1, 0)

  // Digits 8-13: right half using R patterns
  for (let i = 7; i < 13; i++) {
    const digit = parseInt(code[i], 10)
    const pattern = R_PATTERNS[digit]
    modules.push(...pattern.split('').map(Number))
  }

  // End guard: 101
  modules.push(1, 0, 1)

  return modules
}

/**
 * Generates EAN-13 barcode video as YUV4MPEG2 file.
 * @param {string} filePath - Output file path
 * @param {object} options - Optional configuration
 * @returns {string} The file path
 */
function generateEan13Video(filePath, options = {}) {
  const code = options.code || '4006381333931'
  const width = options.width || 640
  const height = options.height || 480
  const moduleWidth = options.moduleWidth || 4
  const barHeight = options.barHeight || 220
  const frameCount = options.frameCount || 30

  // Encode barcode to modules
  const modules = encodeEan13(code)
  const totalModules = modules.length // Should be 95

  // Calculate positioning (centered horizontally)
  const barcodeWidth = totalModules * moduleWidth // 95 * 4 = 380px
  const xOffset = Math.floor((width - barcodeWidth) / 2) // Center: (640-380)/2 = 130
  const yOffset = Math.floor((height - barHeight) / 2) // Center: (480-220)/2 = 130

  // Create frame buffer for one frame (YUV420p format)
  // Y plane: width * height bytes
  // U plane: (width/2) * (height/2) bytes
  // V plane: (width/2) * (height/2) bytes
  const yPlaneSize = width * height
  const uvWidth = Math.floor(width / 2)
  const uvHeight = Math.floor(height / 2)
  const uvPlaneSize = uvWidth * uvHeight

  // Initialize Y plane with white (Y=235)
  const yPlane = new Uint8Array(yPlaneSize).fill(235)
  
  // Draw black bars (Y=16) for barcode modules
  for (let i = 0; i < totalModules; i++) {
    if (modules[i] === 1) {
      // This is a black bar
      const xStart = xOffset + i * moduleWidth
      const xEnd = xStart + moduleWidth
      
      for (let y = yOffset; y < yOffset + barHeight; y++) {
        for (let x = xStart; x < xEnd && x < width; x++) {
          const idx = y * width + x
          if (idx < yPlaneSize) {
            yPlane[idx] = 16 // Black
          }
        }
      }
    }
  }

  // U and V planes: neutral gray (128) for all frames
  const uPlane = new Uint8Array(uvPlaneSize).fill(128)
  const vPlane = new Uint8Array(uvPlaneSize).fill(128)

  // Build complete file content
  const chunks = []

  // Header
  const header = `YUV4MPEG2 W${width} H${height} F5:1 Ip A0:0 C420jpeg\n`
  chunks.push(Buffer.from(header, 'ascii'))

  // Frames
  for (let f = 0; f < frameCount; f++) {
    // Frame marker
    chunks.push(Buffer.from('FRAME\n', 'ascii'))
    
    // Y plane
    chunks.push(Buffer.from(yPlane))
    
    // U plane
    chunks.push(Buffer.from(uPlane))
    
    // V plane
    chunks.push(Buffer.from(vPlane))
  }

  // Write to file
  const outputBuffer = Buffer.concat(chunks)
  fs.writeFileSync(filePath, outputBuffer)

  return filePath
}

// CLI mode
if (require.main === module) {
  const args = process.argv.slice(2)
  
  if (args.length < 1) {
    console.error('Usage: node generate-ean13-video.cjs <output.y4m>')
    process.exit(1)
  }

  const outputPath = path.resolve(args[0])
  
  try {
    generateEan13Video(outputPath)
    console.log(`Generated EAN-13 barcode video: ${outputPath}`)
  } catch (err) {
    console.error('Error generating video:', err.message)
    process.exit(1)
  }
}

module.exports = { generateEan13Video, encodeEan13 }
