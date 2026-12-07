/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file UserForm.jsx
 * @description Form component for creating/editing staff users (teachers, admins)
 * @module portal/components/admin/UserForm
 */

import React from 'react';
import { Form, Input, Select } from 'antd';

const { Option } = Select;

/**
 * Form for creating or editing staff user accounts
 * Includes fields for name, email, role, and account status
 *
 * @component
 * @param {Object} props
 * @param {Object} props.form - Ant Design form instance
 * @returns {JSX.Element} Staff user form fields
 */
const UserForm = ({ form }) => {
  return (
    <Form form={form} layout="vertical" name="userForm">
      <Form.Item name="firstName" label="First Name" rules={[{ required: true }]}>
        <Input />
      </Form.Item>
      <Form.Item name="lastName" label="Last Name" rules={[{ required: true }]}>
        <Input />
      </Form.Item>
      <Form.Item name="email" label="Email" rules={[{ required: true, type: 'email' }]}>
        <Input />
      </Form.Item>
      <Form.Item name="userType" label="Role" rules={[{ required: true }]}>
        <Select placeholder="Select a role">
          <Option value="teacher">Teacher</Option>
          <Option value="admin">Admin</Option>
        </Select>
      </Form.Item>
      <Form.Item name="account_status" label="Account Status" rules={[{ required: true }]}>
        <Select placeholder="Select a status">
          <Option value="active">Active</Option>
          <Option value="suspended">Suspended</Option>
          <Option value="pending_verification">Pending</Option>
          <Option value="deactivated">Deactivated</Option>
        </Select>
      </Form.Item>
    </Form>
  );
};

export default UserForm;
