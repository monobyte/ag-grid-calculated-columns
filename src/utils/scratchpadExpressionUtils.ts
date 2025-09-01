import { create, all } from "mathjs";
import type { IBond } from "../types";

type RoundingMode = 'UP' | 'DOWN' | 'CEILING' | 'FLOOR' | 'HALF_UP' | 'HALF_DOWN' | 'HALF_EVEN';

const math = create(all);

// Configure mathjs to handle different rounding modes
const roundingFunctions: Record<RoundingMode, (n: number, p: number) => number> = {
  UP: (n: number, p: number) => Math.ceil(n * 10 ** p) / 10 ** p,
  DOWN: (n: number, p: number) => Math.floor(n * 10 ** p) / 10 ** p,
  CEILING: (n: number, p: number) => Math.ceil(n * 10 ** p) / 10 ** p,
  FLOOR: (n: number, p: number) => Math.floor(n * 10 ** p) / 10 ** p,
  HALF_UP: (n: number, p: number) => {
    const m = 10 ** p;
    return Math.round(n * m) / m;
  },
  HALF_DOWN: (n: number, p: number) => {
    const m = 10 ** p;
    return n > 0 ? Math.floor(n * m + 0.5) / m : Math.ceil(n * m - 0.5) / m;
  },
  HALF_EVEN: (n: number, p: number) => {
    const m = 10 ** p;
    const r = n * m;
    const i = Math.floor(r);
    const f = r - i;
    if (f !== 0.5) return Math.round(r) / m;
    return (i % 2 === 0 ? i : i + 1) / m;
  },
};

// Get nested property value using dot notation
const getNestedValue = (obj: any, path: string): any => {
  return path.split('.').reduce((current, key) => current?.[key], obj);
};

// Get all possible field paths from a sample row
const getAllFieldPaths = (sampleRow: IBond): string[] => {
  const paths: string[] = [];
  
  const traverse = (obj: any, prefix = '') => {
    Object.keys(obj).forEach(key => {
      const path = prefix ? `${prefix}.${key}` : key;
      if (typeof obj[key] === 'object' && obj[key] !== null && !Array.isArray(obj[key])) {
        traverse(obj[key], path);
      } else {
        paths.push(path);
      }
    });
  };
  
  traverse(sampleRow);
  return paths;
};

// Extract all values for a field from all rows
const extractFieldValues = (rows: IBond[], fieldPath: string): number[] => {
  return rows
    .map(row => getNestedValue(row, fieldPath))
    .filter(value => typeof value === 'number' && !isNaN(value));
};

// Multi-row aggregate functions (keeping for backward compatibility)
const aggregateFunctions = {
  SUM: (rows: IBond[], fieldPath: string): number => {
    const values = extractFieldValues(rows, fieldPath);
    return values.reduce((sum, val) => sum + val, 0);
  },
  
  AVG: (rows: IBond[], fieldPath: string): number => {
    const values = extractFieldValues(rows, fieldPath);
    if (values.length === 0) return 0;
    return values.reduce((sum, val) => sum + val, 0) / values.length;
  },
  
  MIN: (rows: IBond[], fieldPath: string): number => {
    const values = extractFieldValues(rows, fieldPath);
    if (values.length === 0) return 0;
    return Math.min(...values);
  },
  
  MAX: (rows: IBond[], fieldPath: string): number => {
    const values = extractFieldValues(rows, fieldPath);
    if (values.length === 0) return 0;
    return Math.max(...values);
  },
  
  COUNT: (rows: IBond[], fieldPath: string): number => {
    return extractFieldValues(rows, fieldPath).length;
  },
  
  FIRST: (rows: IBond[], fieldPath: string): number => {
    if (rows.length === 0) return 0;
    const value = getNestedValue(rows[0], fieldPath);
    return typeof value === 'number' ? value : 0;
  },
  
  LAST: (rows: IBond[], fieldPath: string): number => {
    if (rows.length === 0) return 0;
    const value = getNestedValue(rows[rows.length - 1], fieldPath);
    return typeof value === 'number' ? value : 0;
  }
};

// Create a custom mathjs instance with aggregate functions only
// We'll handle row access through expression preprocessing instead
const createScratchpadMath = (rows: IBond[]) => {
  const customMath = create(all);
  
  // Import only aggregate functions to avoid conflicts
  const functionsToImport = Object.keys(aggregateFunctions).reduce((acc, funcName) => {
    acc[funcName] = (fieldPath: string) => {
      const func = aggregateFunctions[funcName as keyof typeof aggregateFunctions];
      return func(rows, fieldPath);
    };
    return acc;
  }, {} as Record<string, (fieldPath: string) => number>);
  
  // Create a custom ROW function that can access specific row fields
  functionsToImport['ROW'] = (rowIndex: number, fieldPath: string) => {
    if (rowIndex < 1 || rowIndex > rows.length) {
      throw new Error(`Row index ${rowIndex} is out of range (1-${rows.length})`);
    }
    const row = rows[rowIndex - 1]; // Convert to 0-based index
    const value = getNestedValue(row, fieldPath);
    return typeof value === 'number' ? value : (typeof value === 'boolean' ? (value ? 1 : 0) : 0);
  };
  
  customMath.import(functionsToImport, { override: true });
  
  return customMath;
};

export const createScratchpadExpressionValueGetter = (
  expression: string,
  rows: IBond[],
  roundingMode?: RoundingMode,
  decimalPlaces?: number
) => {
  return () => {
    if (rows.length === 0) return "";

    try {
      const customMath = createScratchpadMath(rows);
      const parser = customMath.parser();
      
      // Pre-process the expression to handle different types of references
      let processedExpression = expression;
      
      // 1. Convert aggregate function calls like SUM(Composite.MidPrice) to SUM("Composite.MidPrice")
      processedExpression = processedExpression.replace(
        /\b(SUM|AVG|MIN|MAX|COUNT|FIRST|LAST)\s*\(\s*([A-Za-z][A-Za-z0-9_.]*)\s*\)/g,
        '$1("$2")'
      );

      // 2. Convert row references like row1.TwBid to ROW(1, "TwBid")
      // This regex matches rowN.fieldPath and converts it to ROW(N, "fieldPath")
      processedExpression = processedExpression.replace(
        /\brow(\d+)\.([A-Za-z][A-Za-z0-9_.]*)\b/g,
        'ROW($1, "$2")'
      );

      let result = parser.evaluate(processedExpression);

      if (result === '#ERROR!') {
        return result;
      }

      if (
        typeof result === "number" &&
        roundingMode &&
        decimalPlaces !== undefined
      ) {
        const roundFn = roundingFunctions[roundingMode];
        if (roundFn) {
          result = roundFn(result, decimalPlaces);
        }
      }

      return result;
    } catch (e) {
      console.error('Scratchpad expression error:', e);
      return "#ERROR!";
    }
  };
};

// Helper function to validate expressions
export const validateScratchpadExpression = (expression: string, rows: IBond[]): { isValid: boolean; error?: string } => {
  try {
    const valueGetter = createScratchpadExpressionValueGetter(expression, rows);
    const result = valueGetter();
    return { isValid: result !== "#ERROR!" };
  } catch (error) {
    return { isValid: false, error: error instanceof Error ? error.message : 'Unknown error' };
  }
};