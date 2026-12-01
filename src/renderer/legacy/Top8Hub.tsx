// @ts-nocheck — kept from the previous version; typed checks are relaxed for these screens.
// src/renderer/legacy/Top8Hub.tsx
import React, { useState } from 'react';
import { SegmentedControl } from '@mantine/core';
import { PageHeader } from '../components/ui';
import Top8Maker from './Top8Maker';
import Top8Results from './Top8Results';

type TabType = 'maker' | 'results';

export default function Top8Hub() {
  const [activeTab, setActiveTab] = useState<TabType>('maker');

  return (
    <div>
      <PageHeader
        title="Top 8 graphics"
        subtitle="Fill a Top 8 from an event's standings, check names and characters, then export a CSV for your stream or social graphics."
      >
        <div>
          <SegmentedControl
            value={activeTab}
            onChange={(v) => setActiveTab(v as TabType)}
            data={[
              { value: 'maker', label: 'Top 8 bracket' },
              { value: 'results', label: 'Final results' },
            ]}
          />
        </div>
      </PageHeader>

      <div className="panel" style={{ padding: '20px', minHeight: '500px' }}>
        {activeTab === 'maker' ? <Top8Maker /> : <Top8Results />}
      </div>
    </div>
  );
}
