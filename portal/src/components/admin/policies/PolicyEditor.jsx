/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PolicyEditor.jsx
 * @description Modal form for creating and editing app restriction policies
 * @module portal/components/admin/policies/PolicyEditor
 */

import React, { useEffect } from 'react';
import { Modal, Form, Input, Select, Checkbox, Divider, Alert, Space } from 'antd';
import { POLICY_APP_KEYS, POLICY_CATEGORIES_WITH_EXAMPLES, hasAllMusicApps, addMusicApps } from '../../../config/policyItems';

const { TextArea } = Input;
const { Option } = Select;

/**
 * Modal form for creating or editing policies
 * Uses blacklist mode - block specific items, allow everything else
 *
 * @component
 * @param {Object} props
 * @param {boolean} props.open - Whether modal is visible
 * @param {Function} props.onCancel - Cancel callback
 * @param {Function} props.onOk - Submit callback with policy data
 * @param {Object} [props.editingPolicy] - Existing policy to edit (null for create)
 * @param {boolean} [props.loading=false] - Loading state for submit button
 * @param {Object} props.form - Ant Design form instance
 * @returns {JSX.Element} Policy editor modal
 */
const PolicyEditor = ({ open, onCancel, onOk, editingPolicy, loading, form }) => {
  useEffect(() => {
    if (open) {
      if (editingPolicy) {
        const allowAppKeys = editingPolicy.rules?.allow?.appKeys || [];

        // Check if music apps are in allow list
        const allowMusicApps = hasAllMusicApps(allowAppKeys);

        // Editing existing policy
        form.setFieldsValue({
          name: editingPolicy.name,
          description: editingPolicy.description,
          active: editingPolicy.active,
          block_appKeys: editingPolicy.rules?.block?.appKeys || [],
          block_categoryKeys: editingPolicy.rules?.block?.categoryKeys || [],
          allow_musicApps: allowMusicApps,
        });
      } else {
        // Creating new policy
        form.resetFields();
        form.setFieldsValue({
          active: true,
          allow_musicApps: false,
        });
      }
    }
  }, [open, editingPolicy, form]);

  const handleOk = () => {
    form
      .validateFields()
      .then((values) => {
        // Build allow list - only music apps if checkbox is checked
        const allowAppKeys = values.allow_musicApps ? addMusicApps([]) : [];

        const policyData = {
          name: values.name,
          description: values.description,
          mode: 'block_specific',
          active: values.active !== undefined ? values.active : true,
          rules: {
            allow: {
              appKeys: allowAppKeys,
              categoryKeys: [],
            },
            block: {
              appKeys: values.block_appKeys || [],
              categoryKeys: values.block_categoryKeys || [],
            },
          },
        };
        onOk(policyData);
      })
      .catch((info) => {
        console.log('Validation Failed:', info);
      });
  };

  return (
    <Modal
      title={editingPolicy ? 'Edit Policy' : 'Create New Policy'}
      open={open}
      onCancel={onCancel}
      onOk={handleOk}
      confirmLoading={loading}
      width={700}
      destroyOnClose
    >
      <Form form={form} layout="vertical" name="policyEditorForm">
        <Form.Item
          name="name"
          label="Policy Name"
          rules={[{ required: true, message: 'Please enter a policy name' }]}
        >
          <Input placeholder="e.g., 'Standard Classroom', 'Study Hall', 'Exam Mode'" />
        </Form.Item>

        <Form.Item name="description" label="Description">
          <TextArea rows={2} placeholder="Brief description of this policy's purpose..." />
        </Form.Item>

        <Alert
          message="Block specific apps and categories. Everything else is allowed."
          description={
            <div style={{ marginTop: 8 }}>
              <strong>Note:</strong> Some items cannot be blocked for safety:
              <ul style={{ marginTop: 4, marginBottom: 0 }}>
                <li><strong>Apps:</strong> Phone, Settings (required by iOS)</li>
              </ul>
            </div>
          }
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
        />

        <Divider>Blocked Items</Divider>

        <Form.Item name="block_categoryKeys" label="Blocked Categories">
          <Select mode="multiple" placeholder="Select categories to block">
            {POLICY_CATEGORIES_WITH_EXAMPLES.map((cat) => {
              const match = cat.label.match(/^(.+?)\s*(\(.+\))$/);
              if (match) {
                const [, category, examples] = match;
                return (
                  <Option key={cat.key} value={cat.key}>
                    <strong>{category}</strong> {examples}
                  </Option>
                );
              }
              return (
                <Option key={cat.key} value={cat.key}>
                  <strong>{cat.label}</strong>
                </Option>
              );
            })}
          </Select>
        </Form.Item>

        <Form.Item name="block_appKeys" label="Blocked Individual Apps">
          <Select
            mode="multiple"
            placeholder="Select individual apps to block"
            options={POLICY_APP_KEYS.map((key) => ({ label: key, value: key }))}
          />
        </Form.Item>

        <Divider />

        <Form.Item name="allow_musicApps" valuePropName="checked">
          <Checkbox>
            <Space direction="vertical" size={0}>
              <span><strong>Allow Music Apps</strong></span>
              <span style={{ color: '#8c8c8c', fontSize: 12 }}>
                When Entertainment is blocked, check this to still allow Spotify, Apple Music, YouTube Music, etc.
              </span>
            </Space>
          </Checkbox>
        </Form.Item>

        <Divider />
        <Form.Item name="active" valuePropName="checked" initialValue={true}>
          <Checkbox>Policy is Active</Checkbox>
        </Form.Item>
      </Form>
    </Modal>
  );
};

export default PolicyEditor;
