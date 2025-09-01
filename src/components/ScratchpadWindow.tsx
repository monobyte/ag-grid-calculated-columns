import { useState, useEffect, useMemo, useRef } from 'react';
import { Modal, Button, Group, Text, CloseButton } from '@mantine/core';
import { AgGridReact } from '@ag-grid-community/react';
import type { ColDef, GridApi, GridReadyEvent, ValueFormatterParams } from '@ag-grid-community/core';
import type { IBond } from '../types';
import { ScratchpadColumnManager } from './ScratchpadColumnManager';
import { createScratchpadExpressionValueGetter } from '../utils/scratchpadExpressionUtils';

interface ScratchpadColumn {
  id: string;
  headerName: string;
  expression: string;
  roundingMode?: 'UP' | 'DOWN' | 'CEILING' | 'FLOOR' | 'HALF_UP' | 'HALF_DOWN' | 'HALF_EVEN';
  decimalPlaces?: number;
}

interface ScratchpadWindowProps {
  id: string;
  selectedRows: IBond[];
  onClose: () => void;
  allRowData: IBond[];
}

const twoDecimalPlacesFormatter = (params: ValueFormatterParams) => {
  if (typeof params.value === 'number') {
    return params.value.toFixed(2);
  }
  return params.value;
};

export const ScratchpadWindow = ({ id, selectedRows, onClose, allRowData }: ScratchpadWindowProps) => {
  const gridApiRef = useRef<GridApi | null>(null);
  const [columns, setColumns] = useState<ScratchpadColumn[]>([]);
  const [managerOpened, setManagerOpened] = useState(false);
  const [currentRows, setCurrentRows] = useState(selectedRows);

  // Update rows when allRowData changes to maintain sync
  useEffect(() => {
    const updatedRows = selectedRows.map(selectedRow => {
      const updated = allRowData.find(row => row.RecordId === selectedRow.RecordId);
      return updated || selectedRow;
    });
    setCurrentRows(updatedRows);
  }, [allRowData, selectedRows]);

  // Log when columns change for debugging
  useEffect(() => {
    console.log('Columns changed, count:', columns.length);
  }, [columns]);

  // For scratchpad, we don't need base columns - only calculated columns
  const baseColDefs = useMemo<ColDef[]>(() => [], []);

  const addColumn = (col: Omit<ScratchpadColumn, 'id'>) => {
    const newCol = { ...col, id: `scratch_${Date.now()}` };
    setColumns(prev => [...prev, newCol]);
  };

  const updateColumn = (colId: string, updatedCol: Omit<ScratchpadColumn, 'id'>) => {
    setColumns(prev => prev.map(c => c.id === colId ? { ...c, ...updatedCol } : c));
  };

  const deleteColumn = (colId: string) => {
    setColumns(prev => prev.filter(c => c.id !== colId));
  };

  const onGridReady = (params: GridReadyEvent) => {
    console.log('Scratchpad grid ready!', 'Source rows:', currentRows.length, 'Calculated columns:', columns.length);
    gridApiRef.current = params.api;
    params.api.sizeColumnsToFit();
  };

  // Create a single row with all calculated values
  const scratchpadRowData = useMemo(() => {
    const rowData: any = { id: 'calc-row' };
    
    columns.forEach(c => {
      const valueGetter = createScratchpadExpressionValueGetter(
        c.expression, 
        currentRows, 
        c.roundingMode, 
        c.decimalPlaces
      );
      rowData[c.id] = valueGetter();
      console.log('Pre-calculated column', c.headerName, 'value:', rowData[c.id]);
    });
    
    return [rowData];
  }, [columns, currentRows]);

  const columnDefs = useMemo(() => {
    const dynamicColDefs: ColDef[] = columns.map(c => {
      console.log('Creating column def for:', c.headerName, 'with expression:', c.expression);
      return {
        headerName: c.headerName,
        colId: c.id,
        field: c.id, // Use field instead of valueGetter for direct access
        valueFormatter: (params: ValueFormatterParams) => {
          if (typeof params.value === 'number' && c.decimalPlaces !== undefined) {
            return params.value.toFixed(c.decimalPlaces);
          }
          return params.value;
        },
        width: 120
      };
    });
    console.log('Total columns:', dynamicColDefs.length, 'Calculated columns:', dynamicColDefs.length);
    return dynamicColDefs;
  }, [columns]);

  const defaultColDef = useMemo<ColDef>(() => ({
    sortable: true,
    filter: true,
    resizable: true,
    flex: 1,
  }), []);

  return (
    <Modal 
      opened={true} 
      onClose={onClose} 
      title={
        <Group justify="space-between" style={{ width: '100%' }}>
          <Text fw={600}>Scratchpad - {currentRows.length} rows</Text>
          <Group gap="xs">
            <Button size="xs" onClick={() => setManagerOpened(true)}>
              Manage Columns
            </Button>
            <CloseButton onClick={onClose} />
          </Group>
        </Group>
      }
      size="95%"
      withCloseButton={false}
      styles={{
        modal: { height: '80vh', maxHeight: '80vh' },
        body: { height: '70vh', padding: 0, display: 'flex', flexDirection: 'column' }
      }}
    >
      <div style={{ padding: '16px', height: '100%', display: 'flex', flexDirection: 'column' }}>
        <div className="ag-theme-quartz" style={{ flex: 1, width: '100%', height: '100%' }}>
          <AgGridReact
            key={`scratchpad-${columns.length}`}
            rowData={scratchpadRowData}
            columnDefs={columnDefs}
            defaultColDef={defaultColDef}
            onGridReady={onGridReady}
            getRowId={(params) => params.data.id}
            headerHeight={40}
            rowHeight={50}
          />
        </div>
      </div>
      
      {managerOpened && (
        <ScratchpadColumnManager
          opened={managerOpened}
          onClose={() => setManagerOpened(false)}
          columns={columns}
          addColumn={addColumn}
          updateColumn={updateColumn}
          deleteColumn={deleteColumn}
          scratchpadRows={currentRows}
        />
      )}
    </Modal>
  );
};