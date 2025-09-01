import { useState, useMemo, useRef } from 'react';
import { Modal, Button, TextInput, Text, Textarea, Group, SimpleGrid, Paper, ScrollArea, Select, NumberInput, Tooltip, Badge, Divider, Accordion } from '@mantine/core';
import { generateFields } from '../utils/schemaUtils';
import type { IBond } from '../types';
import { createScratchpadExpressionValueGetter } from '../utils/scratchpadExpressionUtils';

type RoundingMode = 'UP' | 'DOWN' | 'CEILING' | 'FLOOR' | 'HALF_UP' | 'HALF_DOWN' | 'HALF_EVEN';

interface ScratchpadColumn {
  id: string;
  headerName: string;
  expression: string;
  roundingMode?: RoundingMode;
  decimalPlaces?: number;
}

const roundingModes: RoundingMode[] = ['UP', 'DOWN', 'CEILING', 'FLOOR', 'HALF_UP', 'HALF_DOWN', 'HALF_EVEN'];

const roundingModeOptions = roundingModes.map(mode => ({
  value: mode,
  label: mode.replace(/_/g, ' '),
}));

interface ScratchpadExpressionBuilderProps {
  opened: boolean;
  onClose: () => void;
  onSave: (col: Omit<ScratchpadColumn, 'id'>) => void;
  existingCol: ScratchpadColumn | null;
  scratchpadRows: IBond[];
}

const operators = ['+', '-', '*', '/', '(', ')', ',', '=', '!=', '>', '<', '>=', '<='];
const aggregateFunctions = ['SUM', 'AVG', 'MIN', 'MAX', 'COUNT', 'FIRST', 'LAST'];

export const ScratchpadExpressionBuilder = ({ 
  opened, 
  onClose, 
  onSave, 
  existingCol, 
  scratchpadRows 
}: ScratchpadExpressionBuilderProps) => {
  const [headerName, setHeaderName] = useState(existingCol?.headerName || '');
  const [expression, setExpression] = useState(existingCol?.expression || '');
  const [roundingMode, setRoundingMode] = useState<RoundingMode | undefined>(existingCol?.roundingMode);
  const [decimalPlaces, setDecimalPlaces] = useState<number | undefined>(existingCol?.decimalPlaces);

  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const rowFields = useMemo(() => {
    return scratchpadRows.map((row, index) => ({
      rowKey: `row${index + 1}`,
      recordId: row.RecordId,
      fields: generateFields(row)
    }));
  }, [scratchpadRows]);

  const insertText = (text: string) => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const newText = expression.substring(0, start) + text + expression.substring(end);
    setExpression(newText);
    textarea.focus();
  };

  const handleSave = () => {
    onSave({ headerName, expression, roundingMode, decimalPlaces });
  };

  const previewResult = useMemo(() => {
    if (!expression || scratchpadRows.length === 0) return 'Enter an expression';
    
    try {
      const valueGetter = createScratchpadExpressionValueGetter(expression, scratchpadRows, roundingMode, decimalPlaces);
      const result = valueGetter();

      if (typeof result === 'number' && decimalPlaces !== undefined) {
        return result.toFixed(decimalPlaces);
      }

      return String(result);
    } catch (error) {
      return '#ERROR!';
    }
  }, [expression, scratchpadRows, roundingMode, decimalPlaces]);

  return (
    <Modal opened={opened} onClose={onClose} title={existingCol ? 'Edit Scratchpad Column' : 'Add New Scratchpad Column'} size="90%">
      <SimpleGrid cols={2} spacing="md">
        <div>
          <Tooltip label="The name that will appear as the column header in the scratchpad grid.">
            <TextInput
              label="Column Name"
              placeholder="e.g., Bid Spread"
              value={headerName}
              onChange={(event) => setHeaderName(event.currentTarget.value)}
              required
            />
          </Tooltip>
          <Group grow mt="sm">
            <Tooltip label="Determines how the calculated value is rounded. If not set, no rounding is applied.">
              <Select
                label="Rounding Mode"
                placeholder="Default"
                value={roundingMode}
                onChange={(value) => setRoundingMode(value as RoundingMode)}
                data={roundingModeOptions}
                clearable
              />
            </Tooltip>
            <Tooltip label="Formats the calculated value to a fixed number of decimal places.">
              <NumberInput
                label="Decimal Places"
                placeholder="e.g., 2"
                value={decimalPlaces}
                onChange={(value) => setDecimalPlaces(typeof value === 'number' ? value : undefined)}
                min={0}
                max={10}
              />
            </Tooltip>
          </Group>
          
          <Text size="sm" mt="md" mb="xs">Multi-Row Functions:</Text>
          <Group gap="xs" mb="sm">
            {aggregateFunctions.map(func => (
              <Button key={func} variant="filled" size="xs" onClick={() => insertText(`${func}(`)}>
                {func}
              </Button>
            ))}
          </Group>
          
          <Text size="sm" mb="xs">Operators:</Text>
          <Group gap="xs" mb="sm">
            {operators.map(op => (
              <Button key={op} variant="outline" size="xs" onClick={() => insertText(` ${op} `)}>
                {op}
              </Button>
            ))}
          </Group>
          
          <Text size="sm" mb="xs">Expression:</Text>
          <Textarea
            ref={textareaRef}
            value={expression}
            onChange={(event) => setExpression(event.currentTarget.value)}
            placeholder="e.g., MAX(Composite.MidPrice) - MIN(Composite.MidPrice)"
            rows={6}
          />
          <Paper withBorder p="xs" mt="sm">
            <Text size="sm">Result (using {scratchpadRows.length} rows): <strong>{previewResult}</strong></Text>
          </Paper>
        </div>
        <div>
          <Group mb="xs">
            <Text size="sm">Available Fields by Row:</Text>
            <Badge size="sm" variant="light">{scratchpadRows.length} rows</Badge>
          </Group>
          <ScrollArea style={{ height: 300 }}>
            <Accordion variant="contained">
              {rowFields.map((rowData) => (
                <Accordion.Item key={rowData.rowKey} value={rowData.rowKey}>
                  <Accordion.Control>
                    <Group>
                      <Badge variant="light" color="blue">{rowData.rowKey}</Badge>
                      <Text size="sm" c="dimmed">{rowData.recordId}</Text>
                    </Group>
                  </Accordion.Control>
                  <Accordion.Panel>
                    <Paper p="xs">
                      {rowData.fields.map(field => (
                        <Text 
                          key={field.name} 
                          size="sm" 
                          style={{ cursor: 'pointer', marginBottom: '2px' }} 
                          onClick={() => insertText(`${rowData.rowKey}.${field.name}`)}
                          c="blue"
                        >
                          {rowData.rowKey}.{field.label}
                        </Text>
                      ))}
                    </Paper>
                  </Accordion.Panel>
                </Accordion.Item>
              ))}
            </Accordion>
          </ScrollArea>
          
          <Divider my="sm" />
          <Text size="xs" c="dimmed">
            <strong>Row-specific expressions:</strong><br/>
            • row1.TwBid + row2.TwBidYield<br/>
            • row1.Composite.MidPrice - row2.Composite.MidPrice<br/>
            • (row1.TwAsk - row1.TwBid) / row1.TwBid<br/>
            <br/>
            <strong>Aggregate functions (optional):</strong><br/>
            • SUM(Composite.MidPrice) - Sum all values<br/>
            • AVG(TwBid) - Average of all values<br/>
            • MAX(field) - MIN(field) - Range calculations<br/>
            <br/>
            <strong>Mixed expressions:</strong><br/>
            • row1.TwBid + AVG(Composite.MidPrice)<br/>
          </Text>
        </div>
      </SimpleGrid>
      <Button onClick={handleSave} mt="md" disabled={!headerName || !expression}>
        Save Column
      </Button>
    </Modal>
  );
};