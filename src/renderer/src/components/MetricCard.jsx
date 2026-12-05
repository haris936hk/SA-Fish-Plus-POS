import { Paper, Text, ThemeIcon } from '@mantine/core';

export default function MetricCard({ title, value, icon: Icon }) {
  return (
    <Paper className="pos-panel pos-metric" withBorder>
      <div>
        <Text className="pos-metric-label">{title}</Text>
        <Text className="pos-metric-value">
          <bdi dir="ltr" className="pos-number">
            {value}
          </bdi>
        </Text>
      </div>
      <ThemeIcon variant="light" size={36}>
        <Icon size={20} stroke={1.7} />
      </ThemeIcon>
    </Paper>
  );
}
