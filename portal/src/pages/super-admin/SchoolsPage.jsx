/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SchoolsPage.jsx
 * @description Super admin schools overview page with district filtering
 *              (data populated via EdLink sync)
 * @module portal/pages/super-admin/SchoolsPage
 */

import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import useDocumentTitle from '../../hooks/useDocumentTitle';
import { Table, Typography, Input, Spin, Select } from 'antd';
import api from '../../services/api';

const { Title } = Typography;
const { Option } = Select;
const { Search } = Input;

/**
 * Schools overview page for super admins
 *
 * Read-only view of EdLink-synced schools with district filtering and search.
 *
 * @component
 * @returns {React.ReactElement} Schools management page
 */
const SchoolsPage = () => {
    useDocumentTitle('Schools');
    const [searchQuery, setSearchQuery] = useState('');
    const [districtFilter, setDistrictFilter] = useState(null);

    const { data: schools = [], isLoading: isLoadingSchools } = useQuery({ queryKey: ['superAdminSchools'], queryFn: () => api.get('/super-admin/schools').then(res => res.data) });
    const { data: districts = [], isLoading: isLoadingDistricts } = useQuery({ queryKey: ['superAdminDistricts'], queryFn: () => api.get('/super-admin/districts').then(res => res.data) });

    const filteredSchools = useMemo(() => {
        return schools
            .filter(s => !districtFilter || s.district_id._id === districtFilter)
            .filter(s => !searchQuery || s.school_name.toLowerCase().includes(searchQuery.toLowerCase()));
    }, [schools, searchQuery, districtFilter]);

    const columns = [
        { title: 'School', dataIndex: 'school_name', sorter: (a, b) => a.school_name.localeCompare(b.school_name) },
        { title: 'District', dataIndex: ['district_id', 'district_name'], sorter: (a, b) => a.district_id.district_name.localeCompare(b.district_id.district_name) },
    ];

    if (isLoadingSchools || isLoadingDistricts) return <Spin />;

    return (
        <div>
            <Title level={2} style={{ marginBottom: 16 }}>Schools ({schools.length})</Title>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
                <Select
                    placeholder="Filter by district"
                    style={{ width: '100%' }}
                    allowClear
                    showSearch
                    filterOption={(input, option) =>
                        option.children.toLowerCase().includes(input.toLowerCase())
                    }
                    onChange={value => setDistrictFilter(value)}
                >
                    {districts.map(d => <Option key={d._id} value={d._id}>{d.district_name}</Option>)}
                </Select>
                <Search
                    placeholder="Search schools..."
                    onChange={(e) => setSearchQuery(e.target.value)}
                    style={{ width: '100%' }}
                />
            </div>
            <Table dataSource={filteredSchools} columns={columns} rowKey="_id" />
        </div>
    );
};

export default SchoolsPage;
