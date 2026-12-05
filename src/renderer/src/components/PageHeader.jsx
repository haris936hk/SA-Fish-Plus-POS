import { Title } from '@mantine/core';

export default function PageHeader({ title, children }) {
  return (
    <header className="pos-page-header">
      <Title order={1}>{title}</Title>
      {children}
    </header>
  );
}
