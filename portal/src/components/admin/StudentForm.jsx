/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file StudentForm.jsx
 * @description Form component for creating/editing student accounts
 * @module portal/components/admin/StudentForm
 */

import React from 'react';
import { Form, Input, Select } from 'antd';

const { Option } = Select;

/**
 * Form for creating or editing student accounts
 * Includes fields for name, grade level, and account status
 *
 * @component
 * @param {Object} props
 * @param {Object} props.form - Ant Design form instance
 * @returns {JSX.Element} Student form fields
 */
const StudentForm = ({ form }) => {
  return (
    <Form form={form} layout="vertical" name="studentForm">
      <Form.Item name="firstName" label="First Name" rules={[{ required: true }]}>
        <Input />
      </Form.Item>
      <Form.Item name="lastName" label="Last Name" rules={[{ required: true }]}>
        <Input />
      </Form.Item>
      <Form.Item name="gradeLevel" label="Grade Level" rules={[{ required: true }]}>
        <Input />
      </Form.Item>
      <Form.Item name="account_status" label="Account Status" rules={[{ required: true }]}>
        <Select placeholder="Select a status">
          <Option value="active">Active</Option>
          <Option value="pending_setup">Pending Setup</Option>
          <Option value="suspended">Suspended</Option>
          <Option value="pending_verification">Pending Verification</Option>
          <Option value="deactivated">Deactivated</Option>
        </Select>
      </Form.Item>
    </Form>
  );
};

export default StudentForm;
